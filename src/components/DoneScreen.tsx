import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes } from '../lib/format';
import {
  removeDropboxFolderMember,
  shareDropboxFolder,
  signInDropboxSharing,
} from '../lib/providers/dropbox';
import {
  googleDriveProvider,
  listGoogleFolderMembers,
  removeGoogleFolderMember,
  shareGoogleDriveFolder,
} from '../lib/providers/googleDrive';
import { selectSwipeCounts } from '../store/swipeReducer';
import { useAppStore } from '../store/useAppStore';
import type { FolderMember, ShareRole } from '../types/photo';
import BlurText from './reactbits/BlurText';
import ShinyText from './reactbits/ShinyText';
import SpotlightCard from './reactbits/SpotlightCard';
import { Button } from './ui/Button';
import { IconCheck, IconCopy, IconDownload } from './ui/Icons';
import { StepProgressPills } from './ui/StepProgressPills';

export function DoneScreen() {
  const photos = useAppStore((s) => s.photos);
  const lastUploadResult = useAppStore((s) => s.lastUploadResult);
  const resetSession = useAppStore((s) => s.resetSession);
  const addToast = useAppStore((s) => s.addToast);

  const counts = useMemo(() => selectSwipeCounts(photos), [photos]);
  const deleteList = useMemo(() => photos.filter((p) => p.decision === 'delete'), [photos]);

  const uploadedCount = lastUploadResult?.uploadedCount ?? counts.keptCount;
  const uploadedBytes =
    lastUploadResult?.uploadedBytes ??
    photos
      .filter((p) => p.decision === 'keep')
      .reduce((acc, p) => acc + (p.compressedSize ?? p.originalSize), 0);
  const providerName = lastUploadResult?.providerName ?? 'Cloud Drive';
  const providerId = lastUploadResult?.providerId;
  const canShareFolder = providerId === 'google-drive' || providerId === 'dropbox';

  const [shareEmail, setShareEmail] = useState('');
  const [shareRole, setShareRole] = useState<ShareRole>('editor');
  const [isSharing, setIsSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [members, setMembers] = useState<FolderMember[]>(() => lastUploadResult?.members ?? []);
  const [isSharedFolder, setIsSharedFolder] = useState<boolean>(
    () => Boolean(lastUploadResult?.isShared) || (lastUploadResult?.members?.length ?? 0) > 0,
  );
  const [dropboxSharedFolderId, setDropboxSharedFolderId] = useState<string | null>(null);
  const [activeAccessToken, setActiveAccessToken] = useState<string | undefined>(
    lastUploadResult?.accessToken,
  );

  const refreshGoogleMembers = useCallback(async () => {
    if (providerId !== 'google-drive' || !lastUploadResult?.folderId || !activeAccessToken) {
      return;
    }
    try {
      const list = await listGoogleFolderMembers({
        accessToken: activeAccessToken,
        folderId: lastUploadResult.folderId,
      });
      setMembers(list);
      if (list.length > 0) {
        setIsSharedFolder(true);
      }
    } catch {
      // Non-fatal if user didn't own the shared folder
    }
  }, [providerId, lastUploadResult?.folderId, activeAccessToken]);

  useEffect(() => {
    void refreshGoogleMembers();
  }, [refreshGoogleMembers]);

  const handleInvite = async () => {
    if (!shareEmail.trim() || !lastUploadResult || isSharing) {
      return;
    }
    setIsSharing(true);
    setShareError(null);

    try {
      if (providerId === 'google-drive') {
        if (!lastUploadResult.folderId) {
          throw new Error('Missing Google Drive folder ID for sharing.');
        }
        const token = activeAccessToken || (await googleDriveProvider.signIn()).accessToken;
        setActiveAccessToken(token);
        const created = await shareGoogleDriveFolder({
          accessToken: token,
          folderId: lastUploadResult.folderId,
          email: shareEmail,
          role: shareRole,
        });
        setMembers((prev) => [...prev.filter((m) => m.email !== created.email), created]);
        setIsSharedFolder(true);
        setShareEmail('');
        addToast(`Shared folder with ${created.email}`, 'success');
      } else if (providerId === 'dropbox') {
        const { accessToken } = await signInDropboxSharing();
        setActiveAccessToken(accessToken);
        const res = await shareDropboxFolder({
          accessToken,
          folderPath: lastUploadResult.folderPath,
          email: shareEmail,
          role: shareRole,
        });
        setDropboxSharedFolderId(res.sharedFolderId);
        setMembers((prev) => [...prev.filter((m) => m.email !== res.member.email), res.member]);
        setIsSharedFolder(true);
        setShareEmail('');
        addToast(`Shared Dropbox folder with ${res.member.email}`, 'success');
      }
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Unable to share folder');
    } finally {
      setIsSharing(false);
    }
  };

  const handleRemoveMember = async (member: FolderMember) => {
    if (!activeAccessToken || !lastUploadResult) {
      return;
    }
    try {
      if (providerId === 'google-drive' && lastUploadResult.folderId) {
        await removeGoogleFolderMember({
          accessToken: activeAccessToken,
          folderId: lastUploadResult.folderId,
          permissionId: member.id,
        });
      } else if (providerId === 'dropbox' && dropboxSharedFolderId) {
        await removeDropboxFolderMember({
          accessToken: activeAccessToken,
          sharedFolderId: dropboxSharedFolderId,
          email: member.email,
        });
      }
      setMembers((prev) => {
        const next = prev.filter((m) => m.id !== member.id);
        if (next.length === 0) {
          setIsSharedFolder(false);
        }
        return next;
      });
      addToast(`Removed ${member.email}`, 'info');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to remove access');
    }
  };

  const checklistText = useMemo(() => {
    const header = [
      `SwipeSweep Manual Deletion Checklist (${new Date().toISOString().slice(0, 10)})`,
      `Uploaded: ${uploadedCount} photos (${formatBytes(uploadedBytes)}) to ${providerName}`,
      `Marked for deletion: ${counts.deleteCount} photos (${formatBytes(counts.deleteBytes)})`,
      '',
      'Files to delete from your device gallery:',
    ];
    const items = deleteList.map(
      (p, idx) => `${idx + 1}. ${p.name} (${formatBytes(p.originalSize)})`,
    );
    return [...header, ...items].join('\n');
  }, [uploadedCount, uploadedBytes, providerName, counts, deleteList]);

  const handleCopyList = async () => {
    const names = deleteList.map((p) => p.name).join('\n');
    try {
      await navigator.clipboard.writeText(names || 'No files marked for deletion.');
      addToast('Copied deletion list to clipboard', 'success');
    } catch {
      addToast('Clipboard unavailable; use Download checklist .txt instead.', 'warning');
    }
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([checklistText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `swipesweep-delete-checklist-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="swipe-radial-bg min-h-app safe-top w-full bg-slate-950 text-slate-300">
      <div className="mx-auto flex min-h-app max-w-2xl flex-col justify-between gap-8 px-4 py-4 sm:py-8">
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300">
                <IconCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <ShinyText text="Backup Complete" color="#6ee7b7" shineColor="#ffffff" speed={2.5} />
              </span>
            </div>
            <StepProgressPills active="done" />
          </header>

          <section className="flex flex-col gap-8">
            <div className="flex flex-col gap-2">
              <h1 className="py-8 text-4xl font-semibold tracking-tight text-slate-100">
                <BlurText
                  text="All backed up."
                  trigger="load"
                  effect="focus"
                  delay={45}
                  stepDuration={0.22}
                />
              </h1>
              <p className="py-2 text-base text-slate-200">
                Uploaded {uploadedCount} photos ({formatBytes(uploadedBytes)}) to {providerName}.{' '}
                {counts.deleteCount} photos marked for deletion ({formatBytes(counts.deleteBytes)}).
              </p>
            </div>

            {canShareFolder && (
              <SpotlightCard
                theme="dark"
                spotlightColor="#818cf8"
                intensity={0.12}
                borderGlow={0.45}
                className="border border-slate-800 bg-slate-900/80 shadow-xl shadow-black/20"
              >
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-semibold tracking-tight text-slate-100">
                        Share folder &amp; permissions
                      </h2>
                      {isSharedFolder || members.length > 0 ? (
                        <span className="rounded-2xl border border-indigo-400/40 bg-indigo-500/15 px-4 py-2 text-xs font-medium text-indigo-300">
                          Shared{members.length > 0 ? ` (${members.length + 1} people)` : ''}
                        </span>
                      ) : (
                        <span className="rounded-2xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-300">
                          Private (Only you)
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-300">
                      Folder: {lastUploadResult?.folderPath}. Give View Only to download, or Can
                      Upload (Editor) so both of you can add photos here.
                    </p>
                  </div>

                  <div className="flex flex-col gap-4">
                    <input
                      type="email"
                      value={shareEmail}
                      placeholder="Collaborator email (e.g. friend@gmail.com)"
                      onChange={(e) => setShareEmail(e.target.value)}
                      className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-base text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    />

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <select
                        aria-label="Collaborator permission role"
                        value={shareRole}
                        onChange={(e) => setShareRole(e.target.value as ShareRole)}
                        className="tap-target rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-base text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      >
                        <option value="editor">Can upload (Editor)</option>
                        <option value="viewer">Can view only (Reader)</option>
                      </select>

                      <Button
                        variant="primary"
                        disabled={!shareEmail.trim() || isSharing}
                        onClick={() => void handleInvite()}
                        className="tap-target w-full sm:w-auto"
                      >
                        {isSharing ? 'Sharing...' : 'Grant Access'}
                      </Button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400">
                    Note: Google Drive and Dropbox do not offer an &ldquo;upload without delete&rdquo;
                    role on personal shared folders—Editor allows both upload and file management in
                    the provider UI, while SwipeSweep itself only ever uploads.
                  </p>

                  {shareError && (
                    <p
                      role="alert"
                      className="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 text-xs text-rose-200"
                    >
                      {shareError}
                    </p>
                  )}

                  {members.length > 0 && (
                    <ul className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                      {members.map((member) => (
                        <li
                          key={member.id}
                          className="flex items-center justify-between gap-4 text-xs text-slate-200"
                        >
                          <span className="truncate">
                            {member.email} ·{' '}
                            <span className="text-indigo-400">
                              {member.role === 'editor' ? 'Can upload (Editor)' : 'View only'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(member)}
                            className="tap-target px-2 text-rose-400 hover:text-rose-300"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </SpotlightCard>
            )}

            <SpotlightCard
              theme="dark"
              spotlightColor="#fb7185"
              intensity={0.1}
              borderGlow={0.45}
              className="border border-slate-800 bg-slate-900/80 shadow-xl shadow-black/20"
            >
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <h2 className="text-lg font-semibold tracking-tight text-slate-100">
                    Manual device cleanup ({deleteList.length})
                  </h2>
                  <p className="text-sm text-slate-300">
                    Browser apps cannot delete files directly from your local photo library. Use this
                    list to remove the rejected shots safely on your device.
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:gap-4">
                  <Button
                    variant="secondary"
                    disabled={deleteList.length === 0}
                    onClick={() => void handleCopyList()}
                    className="tap-target w-full sm:w-auto"
                  >
                    <IconCopy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy list</span>
                  </Button>

                  <Button
                    variant="secondary"
                    onClick={handleDownloadTxt}
                    className="tap-target w-full sm:w-auto"
                  >
                    <IconDownload className="h-4 w-4" aria-hidden="true" />
                    <span>Download checklist .txt</span>
                  </Button>
                </div>

                {deleteList.length > 0 && (
                  <ul className="max-h-48 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/80 p-4 text-sm text-slate-300">
                    {deleteList.map((photo) => (
                      <li
                        key={photo.id}
                        className="flex items-center justify-between gap-4 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-slate-200">{photo.name}</span>
                        <span className="shrink-0 text-slate-400">
                          {formatBytes(photo.originalSize)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="h-[1px] w-full bg-slate-800" />

                <div className="flex flex-col gap-2 text-xs text-slate-400">
                  <p className="font-semibold text-slate-200">Platform deletion steps</p>
                  <p>
                    <strong className="text-slate-300">iOS Photos:</strong> Open Photos → Search
                    filename → Select → Trash icon → Empty Recently Deleted.
                  </p>
                  <p>
                    <strong className="text-slate-300">Android Google Photos / Gallery:</strong> Open
                    Search → Paste filename → Move to Trash.
                  </p>
                  <p>
                    <strong className="text-slate-300">macOS / Windows:</strong> Filter your folder
                    by the downloaded .txt checklist names and delete permanently.
                  </p>
                </div>
              </div>
            </SpotlightCard>
          </section>
        </div>

        <footer className="safe-bottom sticky bottom-0 -mx-4 border-t border-slate-800/80 bg-slate-950/90 px-4 py-4 backdrop-blur-md">
          <Button
            variant="primary"
            onClick={() => void resetSession()}
            className="tap-target w-full"
          >
            Start new session
          </Button>
        </footer>
      </div>
    </main>
  );
}
