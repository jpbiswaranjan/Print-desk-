import { useMemo, useState } from 'react';
import { CreatorIntroScreen } from './components/CreatorIntroScreen';
import { CustomerUploadPage } from './pages/CustomerUploadPage';
import { OperatorDashboard } from './pages/OperatorDashboard';

function parsePermanentUploadRoute(): { pcId: string; uploadCode: string } | null {
  // Primary permanent QR route: /upload/:pcId/:uploadCode
  const pathMatch = window.location.pathname.match(/^\/upload\/([^/]+)\/([^/]+)\/?$/);
  if (pathMatch) {
    return {
      pcId: decodeURIComponent(pathMatch[1]),
      uploadCode: decodeURIComponent(pathMatch[2]),
    };
  }

  // Fallback query-string route if scanned from older link format: /upload/:pcId?code=...
  const legacyMatch = window.location.pathname.match(/^\/upload\/([^/]+)\/?$/);
  if (legacyMatch) {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code') || params.get('token') || '';
    return {
      pcId: decodeURIComponent(legacyMatch[1]),
      uploadCode: code,
    };
  }

  return null;
}

export default function App() {
  const urlUploadRoute = useMemo(() => parsePermanentUploadRoute(), []);

  // Every fresh app launch starts with the Creator Introduction Page (no daily skip).
  // Once the user enters the dashboard in this session, mountDashboard remains true so
  // revisiting the intro screen within the same session never reloads or re-initializes the dashboard.
  const [showCreatorIntro, setShowCreatorIntro] = useState<boolean>(() => !urlUploadRoute);
  const [mountDashboard, setMountDashboard] = useState<boolean>(false);
  const [dashboardVisible, setDashboardVisible] = useState<boolean>(false);
  const [inAppCustomerStation, setInAppCustomerStation] = useState<{
    pcId: string;
    uploadCode: string;
  } | null>(null);

  if (urlUploadRoute) {
    return (
      <CustomerUploadPage
        pcId={urlUploadRoute.pcId}
        uploadCode={urlUploadRoute.uploadCode}
      />
    );
  }

  if (inAppCustomerStation) {
    return (
      <CustomerUploadPage
        pcId={inAppCustomerStation.pcId}
        uploadCode={inAppCustomerStation.uploadCode}
        onReturnToOperator={() => setInAppCustomerStation(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117]">
      {mountDashboard && (
        <div
          className={`transition-opacity duration-300 ease-out ${
            dashboardVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <OperatorDashboard
            onOpenCustomerPreview={(pcId, uploadCode) =>
              setInAppCustomerStation({ pcId, uploadCode })
            }
          />
        </div>
      )}

      {showCreatorIntro && (
        <CreatorIntroScreen
          onBeginEnter={() => setMountDashboard(true)}
          onRevealDashboard={() => setDashboardVisible(true)}
          onContinue={() => setShowCreatorIntro(false)}
        />
      )}
    </div>
  );
}
