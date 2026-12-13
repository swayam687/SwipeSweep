import { useMemo, useRef, useState } from 'react';
import { replaceFilenameExtension } from '../lib/compress/imageMath';
import { formatBytes } from '../lib/format';
import { loadFullResBlob } from '../lib/import/importPhotos';
import { CLOUD_PROVIDERS, getCloudProvider } from '../lib/providers';
import { listDropboxSharedFolders, signInDropboxSharing } from '../lib/providers/dropbox';
import { getGoogleApiKey, pickGoogleDriveFolder } from '../lib/providers/googlePicker';
import { OAuthScopeDeniedError, PopupBlockedError } from '../lib/providers/pkce';
import { getPhotoRecord } from '../lib/storage/photoDb';
import { useAppStore } from '../store/useAppStore';
import type { CloudProviderId } from '../types/photo';
import BlurText from './reactbits/BlurText';
import SpotlightCard from './reactbits/SpotlightCard';
import { Button } from './ui/Button';
import {
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconUpload,
  LogoDropbox,
  LogoGoogleDrive,
  LogoOneDrive,
} from './ui/Icons';
import { SpringProgressBar } from './ui/SpringProgressBar';
import { StepProgressPills } from './ui/StepProgressPills';

function ProviderLogo({ id }: { id: CloudProviderId }) {
  switch (id) {
    case 'google-drive':
      return <LogoGoogleDrive className="h-8 w-8 shrink-0" aria-hidden="true" />;
    case 'onedrive':
      return <LogoOneDrive className="h-8 w-8 shrink-0" aria-hidden="true" />;
    case 'dropbox':
      return <LogoDropbox className="h-8 w-8 shrink-0" aria-hidden="true" />;
  }
}

export function UploadScreen() {
  const photos = useAppStore((s) => s.photos);
  const selectedProvider = useAppStore((s) => s.selectedProvider);
  const targetFolder = useAppStore((s) => s.targetFolder);
  const isOffline = useAppStore((s) => s.isOffline);
  const uploadFolderName = useAppStore((s) => s.uploadFolderName);
  const setSelectedProvider = useAppStore((s) => s.setSelectedProvider);
  const setTargetFolder = useAppStore((s) => s.setTargetFolder);
  const updatePhotoUploadStatus = useAppStore((s) => s.updatePhotoUploadStatus);
  const setLastUploadResult = useAppStore((s) => s.setLastUploadResult);
  const navigate = useAppStore((s) => s.navigate);
  const addToast = useAppStore((s) => s.addToast);

  const [isUploading, setIsUploading] = useState(false);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [folderMode, setFolderMode] = useState<'default' | 'private-new'>('default');
  const [privateFolderName, setPrivateFolderName] = useState<string>(() => {
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    return `SwipeSweep-Private-${date}-${time}`;
  });
  const [dropboxFolders, setDropboxFolders] = useState<
    Array<{ id: string; name: string; path: string }> | null
  >(null);
  const [authError, setAuthError] = useState<{
    kind: 'popup' | 'denied' | 'config' | 'network';
    message: string;
  } | null>(null);
  const [showClientConfig, setShowClientConfig] = useState(false);
  const [googleApiKey, setGoogleApiKey] = useState<string>(() => getGoogleApiKey());
  const [clientIds, setClientIds] = useState<Record<CloudProviderId, string>>(() => ({
    'google-drive':
      import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ||
      localStorage.getItem('swipesweep:client_id:google-drive') ||
      '',
    onedrive:
      import.meta.env.VITE_ONEDRIVE_CLIENT_ID?.trim() ||
      localStorage.getItem('swipesweep:client_id:onedrive') ||
      '',
    dropbox:
      import.meta.env.VITE_DROPBOX_CLIENT_ID?.trim() ||
      localStorage.getItem('swipesweep:client_id:dropbox') ||
      '',
  }));

  const envConfigured: Record<CloudProviderId, boolean> = {
    'google-drive': Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()),
    onedrive: Boolean(import.meta.env.VITE_ONEDRIVE_CLIENT_ID?.trim()),
    dropbox: Boolean(import.meta.env.VITE_DROPBOX_CLIENT_ID?.trim()),
  };
  const hasEnvApiKey = Boolean(import.meta.env.VITE_GOOGLE_API_KEY?.trim());

  const abortControllerRef = useRef<AbortController | null>(null);
  const configSectionRef = useRef<HTMLDivElement>(null);
  const sessionTokenRef = useRef<{ providerId: CloudProviderId; accessToken: string } | null>(null);

  const keptPhotos = useMemo(() => photos.filter((p) => p.decision === 'keep'), [photos]);
  const totalCompressedBytes = useMemo(
    () => keptPhotos.reduce((acc, p) => acc + (p.compressedSize ?? p.originalSize), 0),
    [keptPhotos],
  );

  const uploadedCount = useMemo(
    () => keptPhotos.filter((p) => p.uploadStatus === 'done').length,
    [keptPhotos],
  );
  const failedCount = useMemo(
    () => keptPhotos.filter((p) => p.uploadStatus === 'error').length,
    [keptPhotos],
  );

  const saveClientId = (id: CloudProviderId, value: string) => {
    setClientIds((prev) => ({ ...prev, [id]: value }));
    if (value.trim()) {
      localStorage.setItem(`swipesweep:client_id:${id}`, value.trim());
    } else {
      localStorage.removeItem(`swipesweep:client_id:${id}`);
    }
  };

  const saveGoogleApiKey = (value: string) => {
    setGoogleApiKey(value);
    if (value.trim()) {
      localStorage.setItem('swipesweep:google_api_key', value.trim());
    } else {
      localStorage.removeItem('swipesweep:google_api_key');
    }
  };

  const handlePickSharedFolder = async (providerId: 'google-drive' | 'dropbox') => {
    if (isUploading || isPickingFolder) {
      return;
    }
    setAuthError(null);
    const provider = getCloudProvider(providerId);

    if (!clientIds[providerId].trim()) {
      setShowClientConfig(true);
      setAuthError({
        kind: 'config',
        message: `${provider.name} requires an OAuth Client ID before picking a shared folder.`,
      });
      return;
    }

    if (providerId === 'google-drive' && !googleApiKey.trim()) {
      setShowClientConfig(true);
      setAuthError({
        kind: 'config',
        message:
          'Picking a shared Google Drive folder requires a Google API Key (enable Google Picker API in Cloud Console and paste the key below).',
      });
      window.setTimeout(() => {
        configSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      return;
    }

    setIsPickingFolder(true);
    try {
      if (providerId === 'google-drive') {
        const token =
          sessionTokenRef.current?.providerId === 'google-drive'
            ? sessionTokenRef.current.accessToken
            : (await provider.signIn()).accessToken;
        sessionTokenRef.current = { providerId: 'google-drive', accessToken: token };

        const picked = await pickGoogleDriveFolder(token);
        if (picked) {
          setTargetFolder({
            providerId: 'google-drive',
            id: picked.id,
            name: picked.name,
          });
          setSelectedProvider('google-drive');
          addToast(`Selected shared folder: ${picked.name}`, 'success');
        }
      } else {
        const { accessToken } = await signInDropboxSharing();
        sessionTokenRef.current = { providerId: 'dropbox', accessToken };
        const folders = await listDropboxSharedFolders(accessToken);
        setDropboxFolders(folders);
        if (folders.length === 0) {
          addToast(
            'No shared Dropbox folders found in your account (requires a Full Dropbox app).',
            'info',
          );
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to browse shared folders';
      setAuthError({ kind: 'network', message: msg });
    } finally {
      setIsPickingFolder(false);
    }
  };

  const handleUpload = async (providerId: CloudProviderId) => {
    if (isUploading || keptPhotos.length === 0) {
      return;
    }

    setSelectedProvider(providerId);
    setAuthError(null);
    setIsUploading(true);

    const provider = getCloudProvider(providerId);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (!clientIds[providerId].trim()) {
        setShowClientConfig(true);
        setAuthError({
          kind: 'config',
          message: `${provider.name} requires an OAuth Client ID to open the real sign-in prompt. Paste your ${provider.name} Client ID below (or set VITE_*_CLIENT_ID in .env.local).`,
        });
        window.setTimeout(() => {
          configSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
        return;
      }

      const accessToken =
        sessionTokenRef.current?.providerId === providerId
          ? sessionTokenRef.current.accessToken
          : (await provider.signIn()).accessToken;
      sessionTokenRef.current = { providerId, accessToken };

      const pendingFiles = keptPhotos.filter((p) => p.uploadStatus !== 'done');
      const uploadPayloads: Array<{ id: string; name: string; blob: Blob; mimeType: string }> = [];

      for (const photo of pendingFiles) {
        let compressedBlob: Blob | null = null;
        if (photo.isMock) {
          const response = await fetch(photo.thumbnailUrl);
          compressedBlob = await response.blob();
        } else {
          const record = await getPhotoRecord(photo.id);
          compressedBlob = record?.compressedBlob ?? (await loadFullResBlob(photo.id));
        }
        if (!compressedBlob) {
          updatePhotoUploadStatus(photo.id, 'error', 'Missing file data');
          continue;
        }
        const mimeType = photo.compressedMimeType ?? compressedBlob.type ?? photo.mimeType;
        const targetName = replaceFilenameExtension(photo.name, mimeType);
        uploadPayloads.push({
          id: photo.id,
          name: targetName,
          blob: compressedBlob,
          mimeType,
        });
      }

      const activeTarget = targetFolder?.providerId === providerId ? targetFolder : null;
      const effectiveFolderName =
        folderMode === 'private-new'
          ? privateFolderName.trim() || `SwipeSweep-Private-${new Date().toISOString().slice(0, 10)}`
          : uploadFolderName;

      const result = await provider.upload(uploadPayloads, {
        accessToken,
        folderName: effectiveFolderName,
        targetFolderId: activeTarget?.id,
        targetFolderPath: activeTarget?.pathDisplay,
        createUniqueFolder: !activeTarget && folderMode === 'private-new',
        concurrency: 3,
        signal: controller.signal,
        onFileProgress: (fileId, status, error) => {
          updatePhotoUploadStatus(fileId, status, error);
        },
      });

      if (result.failedFiles.length > 0) {
        setAuthError({
          kind: 'network',
          message: `${result.failedFiles.length} file(s) paused or failed. Click Resume Upload to retry only failed files.`,
        });
        addToast('Some files did not finish uploading. You can resume anytime.', 'warning');
      } else {
        const allDoneBytes = keptPhotos.reduce(
          (acc, p) => acc + (p.compressedSize ?? p.originalSize),
          0,
        );
        setLastUploadResult({
          providerId,
          providerName: provider.name,
          uploadedCount: keptPhotos.length,
          uploadedBytes: allDoneBytes,
          folderPath: activeTarget ? activeTarget.name : result.folderPath,
          folderId: result.folderId ?? activeTarget?.id,
          isShared: result.isShared,
          members: result.members,
          accessToken,
        });
        navigate('done');
      }
    } catch (error) {
      if (error instanceof PopupBlockedError) {
        setAuthError({
          kind: 'popup',
          message:
            'Your browser blocked the sign-in popup. Allow popups for this site and click Retry Sign-In.',
        });
      } else if (error instanceof OAuthScopeDeniedError) {
        setAuthError({
          kind: 'denied',
          message:
            'Access scope was denied. Pick another cloud provider below or retry authorization.',
        });
      } else {
        const message = error instanceof Error ? error.message : 'Upload failed';
        const kind = message.includes('Client ID') ? 'config' : 'network';
        setAuthError({ kind, message });
        if (kind === 'config') {
          setShowClientConfig(true);
        }
      }
    } finally {
      setIsUploading(false);
      abortControllerRef.current = null;
    }
  };

  const uploadProgress = keptPhotos.length > 0 ? uploadedCount / keptPhotos.length : 0;
  const anyUnconfigured = CLOUD_PROVIDERS.some((p) => !clientIds[p.id].trim());

  return (
    <main className="swipe-radial-bg min-h-app safe-top safe-bottom w-full bg-slate-950 text-slate-300">
      <div className="mx-auto flex min-h-app max-w-2xl flex-col justify-between gap-8 px-4 py-4 sm:py-8">
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Button variant="secondary" onClick={() => navigate('compress')} className="tap-target">
              <IconArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </Button>
            <span className="truncate rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-2 text-xs font-medium text-slate-300">
              {targetFolder
                ? `Shared: ${targetFolder.name}`
                : folderMode === 'private-new'
                  ? `Private: ${privateFolderName}`
                  : `Folder: ${uploadFolderName}`}
            </span>
          </div>
          <StepProgressPills active="upload" />
        </header>

        <section className="flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
              <BlurText
                text="Choose your cloud drive"
                trigger="load"
                effect="focus"
                delay={45}
                stepDuration={0.22}
              />
            </h1>
            <p className="py-2 text-base text-slate-300">
              Ready to upload {keptPhotos.length} compressed photos (
              {formatBytes(totalCompressedBytes)}). Compare free tier limits before connecting.
            </p>
          </div>

          {isOffline && (
            <div
              role="status"
              className="flex items-center gap-4 rounded-3xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-200"
            >
              <IconAlert className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Offline detected. Active uploads pause cleanly and resume once online.</span>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-3xl border border-rose-400/50 bg-rose-500/10 p-4 text-sm text-rose-200"
            >
              <p>{authError.message}</p>
              {selectedProvider && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="secondary"
                    onClick={() => void handleUpload(selectedProvider)}
                    className="tap-target"
                  >
                    Retry {getCloudProvider(selectedProvider).name}
                  </Button>
                  {authError.kind === 'denied' && (
                    <Button
                      variant="secondary"
                      onClick={() => setAuthError(null)}
                      className="tap-target"
                    >
                      Try another provider
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4">
            <span className="text-sm font-medium text-slate-200">Destination folder</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setTargetFolder(null);
                  setFolderMode('default');
                }}
                className={`tap-target rounded-2xl border px-4 py-2 text-left text-xs font-medium transition-colors ${
                  !targetFolder && folderMode === 'default'
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                Default ({uploadFolderName})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetFolder(null);
                  setFolderMode('private-new');
                }}
                className={`tap-target rounded-2xl border px-4 py-2 text-left text-xs font-medium transition-colors ${
                  !targetFolder && folderMode === 'private-new'
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                New private folder (Only you)
              </button>
            </div>

            {!targetFolder && folderMode === 'private-new' && (
              <label className="flex flex-col gap-2 text-xs text-slate-400">
                <span>New private folder name (created fresh, unshared)</span>
                <input
                  type="text"
                  value={privateFolderName}
                  onChange={(e) => setPrivateFolderName(e.target.value)}
                  className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-base text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                />
              </label>
            )}
          </div>

          <div className="flex flex-col gap-4">
            {CLOUD_PROVIDERS.map((provider) => {
              const fits = totalCompressedBytes <= provider.freeLimitBytes;
              const isSelected = selectedProvider === provider.id;
              const hasSharedPicker = provider.id === 'google-drive' || provider.id === 'dropbox';
              const activeSharedForProvider =
                targetFolder?.providerId === provider.id ? targetFolder : null;

              return (
                <SpotlightCard
                  key={provider.id}
                  theme="dark"
                  spotlightColor={fits ? '#818cf8' : '#fbbf24'}
                  intensity={0.12}
                  borderGlow={0.5}
                  className={`border bg-slate-900/80 shadow-xl shadow-black/20 ${
                    isSelected ? 'border-indigo-400' : 'border-slate-800'
                  }`}
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-4">
                        <ProviderLogo id={provider.id} />
                        <div className="flex flex-col">
                          <h2 className="text-lg font-semibold tracking-tight text-slate-100">
                            {provider.name}
                          </h2>
                          <span className="text-sm text-slate-400">
                            Free limit: {provider.freeLimitLabel}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        {hasSharedPicker && (
                          <Button
                            variant="secondary"
                            disabled={isUploading || isPickingFolder}
                            onClick={() =>
                              void handlePickSharedFolder(
                                provider.id as 'google-drive' | 'dropbox',
                              )
                            }
                            className="tap-target w-full sm:w-auto"
                          >
                            {isPickingFolder ? 'Opening...' : 'Pick Shared Folder'}
                          </Button>
                        )}

                        <Button
                          variant={isSelected ? 'primary' : 'secondary'}
                          disabled={isUploading || keptPhotos.length === 0}
                          onClick={() => void handleUpload(provider.id)}
                          className="tap-target w-full sm:w-auto"
                        >
                          <IconUpload className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {isUploading && isSelected
                              ? `Uploading (${uploadedCount}/${keptPhotos.length})`
                              : failedCount > 0 && isSelected
                                ? 'Resume Upload'
                                : 'Sign in & Upload'}
                          </span>
                        </Button>
                      </div>
                    </div>

                    {activeSharedForProvider && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-400/40 bg-indigo-500/10 px-4 py-2 text-xs text-indigo-200">
                        <span>Uploading to shared folder: {activeSharedForProvider.name}</span>
                        <button
                          type="button"
                          onClick={() => setTargetFolder(null)}
                          className="tap-target px-2 text-indigo-300 underline hover:text-indigo-100"
                        >
                          Use default folder
                        </button>
                      </div>
                    )}

                    {provider.id === 'dropbox' && dropboxFolders && dropboxFolders.length > 0 && (
                      <div className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                        <span className="text-xs font-medium text-slate-300">
                          Select a mounted Dropbox shared folder:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {dropboxFolders.map((folder) => (
                            <button
                              key={folder.id}
                              type="button"
                              onClick={() => {
                                setTargetFolder({
                                  providerId: 'dropbox',
                                  id: folder.id,
                                  name: folder.name,
                                  pathDisplay: folder.path,
                                });
                                setSelectedProvider('dropbox');
                              }}
                              className={`tap-target rounded-2xl border px-4 py-2 text-xs transition-colors ${
                                targetFolder?.id === folder.id
                                  ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              {folder.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {fits ? (
                        <span className="inline-flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-300">
                          <IconCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                          <span>
                            {formatBytes(totalCompressedBytes)} fits within{' '}
                            {provider.freeLimitLabel}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-300">
                          <IconAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                          <span>
                            {formatBytes(totalCompressedBytes)} may exceed{' '}
                            {provider.freeLimitLabel} free limit
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </SpotlightCard>
              );
            })}
          </div>

          {isUploading && (
            <div className="flex flex-col gap-2 rounded-3xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-sm text-slate-300">
                <span>Uploading batch (concurrency 3)</span>
                <span>
                  {uploadedCount} / {keptPhotos.length}
                </span>
              </div>
              <SpringProgressBar
                progress={uploadProgress}
                label="Cloud upload progress"
                tone="indigo"
              />
            </div>
          )}

          {(anyUnconfigured || !hasEnvApiKey || showClientConfig) && (
            <div
              ref={configSectionRef}
              className="flex flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <button
                type="button"
                onClick={() => setShowClientConfig((v) => !v)}
                className="tap-target flex items-center justify-between text-left text-sm font-medium text-slate-300 hover:text-slate-100"
              >
                <span>Provider Setup (Optional overrides)</span>
                <span className="text-xs text-indigo-400">
                  {showClientConfig ? 'Hide' : 'Configure'}
                </span>
              </button>

              {showClientConfig && (
                <div className="flex flex-col gap-4 pt-2">
                  {CLOUD_PROVIDERS.map((provider) =>
                    envConfigured[provider.id] ? (
                      <div
                        key={provider.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-2 text-xs text-slate-300"
                      >
                        <span>{provider.name} OAuth</span>
                        <span className="text-emerald-400">Configured</span>
                      </div>
                    ) : (
                      <label
                        key={provider.id}
                        className="flex flex-col gap-2 text-xs text-slate-400"
                      >
                        <span>{provider.name} OAuth Client ID</span>
                        <input
                          type="text"
                          value={clientIds[provider.id]}
                          placeholder={`Paste ${provider.name} Client ID`}
                          onChange={(e) => saveClientId(provider.id, e.target.value)}
                          className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-base text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                        />
                      </label>
                    ),
                  )}

                  {hasEnvApiKey ? (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-2 text-xs text-slate-300">
                      <span>Google Shared Folder Picker</span>
                      <span className="text-emerald-400">Configured</span>
                    </div>
                  ) : (
                    <label className="flex flex-col gap-2 text-xs text-slate-400">
                      <span>Google Picker API Key (for Pick Shared Folder)</span>
                      <input
                        type="text"
                        value={googleApiKey}
                        placeholder="Paste Google Cloud API Key"
                        onChange={(e) => saveGoogleApiKey(e.target.value)}
                        className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-base text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <footer className="py-2 text-xs text-slate-400">
          OAuth 2.0 runs directly in your browser. No client secrets are stored or shipped.
        </footer>
      </div>
    </main>
  );
}
