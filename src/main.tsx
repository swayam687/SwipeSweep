import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// Relay OAuth popup callback (PKCE ?code= or Google #access_token=) back to opener window.
const hasOAuthSearch =
  typeof window !== 'undefined' &&
  (window.location.search.includes('code=') || window.location.search.includes('error='));
const hasOAuthHash =
  typeof window !== 'undefined' &&
  (window.location.hash.includes('access_token=') || window.location.hash.includes('error='));

if (
  typeof window !== 'undefined' &&
  window.opener &&
  window.location.origin &&
  (hasOAuthSearch || hasOAuthHash)
) {
  window.opener.postMessage(
    {
      type: 'swipesweep-oauth-callback',
      search: window.location.search,
      hash: window.location.hash,
    },
    window.location.origin,
  );
  window.close();
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
