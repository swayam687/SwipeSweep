import { getGoogleClientId } from './googleDrive';

declare global {
  interface Window {
    gapi?: {
      load: (api: string, options: { callback: () => void; onerror?: () => void }) => void;
    };
    google?: {
      picker?: {
        ViewId: { FOLDERS: string; DOCS: string };
        Feature: { SUPPORT_DRIVES: string };
        Action: { PICKED: string; CANCEL: string };
        Response: { DOCUMENTS: string; ACTION: string };
        Document: { ID: string; NAME: string; MIME_TYPE: string };
        DocsView: new (viewId?: string) => {
          setIncludeFolders: (include: boolean) => unknown;
          setSelectFolderEnabled: (enabled: boolean) => unknown;
          setOwnedByMe: (ownedByMe: boolean) => unknown;
          setMimeTypes: (mimeTypes: string) => unknown;
        };
        PickerBuilder: new () => {
          addView: (view: unknown) => unknown;
          enableFeature: (feature: string) => unknown;
          setOAuthToken: (token: string) => unknown;
          setDeveloperKey: (key: string) => unknown;
          setAppId: (appId: string) => unknown;
          setTitle: (title: string) => unknown;
          setCallback: (cb: (data: Record<string, unknown>) => void) => unknown;
          build: () => { setVisible: (visible: boolean) => void };
        };
      };
    };
  }
}

export function getGoogleApiKey(): string {
  return (
    import.meta.env.VITE_GOOGLE_API_KEY?.trim() ||
    localStorage.getItem('swipesweep:google_api_key') ||
    ''
  );
}

export function getGoogleAppId(): string {
  const explicit = import.meta.env.VITE_GOOGLE_APP_ID?.trim();
  if (explicit) {
    return explicit;
  }
  const clientId = getGoogleClientId();
  const projectNum = clientId.split('-')[0] ?? '';
  return /^\d+$/.test(projectNum) ? projectNum : '';
}

let gapiScriptPromise: Promise<void> | null = null;

function loadGooglePickerApi(): Promise<void> {
  if (window.google?.picker) {
    return Promise.resolve();
  }
  if (!gapiScriptPromise) {
    gapiScriptPromise = new Promise<void>((resolve, reject) => {
      const loadPickerModule = () => {
        if (!window.gapi) {
          reject(new Error('Google API script loaded without gapi'));
          return;
        }
        window.gapi.load('picker', {
          callback: () => resolve(),
          onerror: () => reject(new Error('Failed to load Google Picker module')),
        });
      };

      if (window.gapi) {
        loadPickerModule();
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://apis.google.com/js/api.js';
      script.async = true;
      script.defer = true;
      script.onload = loadPickerModule;
      script.onerror = () => reject(new Error('Failed to load Google Picker script'));
      document.head.appendChild(script);
    });
  }
  return gapiScriptPromise;
}

export async function pickGoogleDriveFolder(
  accessToken: string,
): Promise<{ id: string; name: string } | null> {
  const apiKey = getGoogleApiKey();
  if (!apiKey) {
    throw new Error(
      'Google Picker requires a Google API Key (VITE_GOOGLE_API_KEY). Add one in Provider Settings to browse shared folders.',
    );
  }

  await loadGooglePickerApi();

  const pickerNs = window.google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker failed to initialize.');
  }

  const sharedWithMeView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS);
  sharedWithMeView.setIncludeFolders(true);
  sharedWithMeView.setSelectFolderEnabled(true);
  sharedWithMeView.setOwnedByMe(false);
  sharedWithMeView.setMimeTypes('application/vnd.google-apps.folder');

  const myFoldersView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS);
  myFoldersView.setIncludeFolders(true);
  myFoldersView.setSelectFolderEnabled(true);
  myFoldersView.setMimeTypes('application/vnd.google-apps.folder');

  return new Promise<{ id: string; name: string } | null>((resolve) => {
    const builder = new pickerNs.PickerBuilder();
    builder.addView(sharedWithMeView);
    builder.addView(myFoldersView);
    builder.enableFeature(pickerNs.Feature.SUPPORT_DRIVES);
    builder.setOAuthToken(accessToken);
    builder.setDeveloperKey(apiKey);
    const appId = getGoogleAppId();
    if (appId) {
      builder.setAppId(appId);
    }
    builder.setTitle('Select a Google Drive or Shared Folder');
    builder.setCallback((data: Record<string, unknown>) => {
      const action = data[pickerNs.Response.ACTION];
      if (action === pickerNs.Action.PICKED) {
        const docs = data[pickerNs.Response.DOCUMENTS] as
          | Array<Record<string, string>>
          | undefined;
        const first = docs?.[0];
        if (first) {
          resolve({
            id: first[pickerNs.Document.ID] ?? '',
            name: first[pickerNs.Document.NAME] ?? 'Shared Folder',
          });
          return;
        }
      }
      if (action === pickerNs.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}
