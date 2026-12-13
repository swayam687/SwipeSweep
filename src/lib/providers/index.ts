import type { CloudProvider, CloudProviderId } from '../../types/photo';
import { dropboxProvider } from './dropbox';
import { googleDriveProvider } from './googleDrive';
import { oneDriveProvider } from './oneDrive';

export const CLOUD_PROVIDERS: CloudProvider[] = [
  googleDriveProvider,
  oneDriveProvider,
  dropboxProvider,
];

export function getCloudProvider(id: CloudProviderId): CloudProvider {
  const match = CLOUD_PROVIDERS.find((provider) => provider.id === id);
  if (!match) {
    throw new Error(`Unknown cloud provider: ${id}`);
  }
  return match;
}

export type { CloudProvider };
