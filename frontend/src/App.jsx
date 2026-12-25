import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WeeOProvider } from './context/WeeOContext';
import RiderApp from './pages/RiderApp';
import DriverPartnerApp from './pages/DriverPartnerApp';
import AdminCommandCenter from './pages/AdminCommandCenter';
import GuardianTrackPage from './pages/GuardianTrackPage';
import ChatbotTestPage from './pages/ChatbotTestPage';

export default function App() {
  return (
    <WeeOProvider>
      <BrowserRouter>
        <Routes>
          {/* Consumer / Passenger App ALWAYS opens at / (never auto-redirects to /admin) */}
          <Route path="/" element={<RiderApp />} />
          {/* Dedicated Chauffeur / Rider Partner App */}
          <Route path="/driver" element={<DriverPartnerApp />} />
          <Route path="/rider" element={<DriverPartnerApp />} />
          {/* Shareable Live Guardian Tracking URL */}
          <Route path="/track/:rideId" element={<GuardianTrackPage />} />
          {/* Dedicated AI Chatbot Test Playground */}
          <Route path="/chatbot" element={<ChatbotTestPage />} />
          {/* Separate Admin Command Center (Direct URL /admin only — no buttons in Consumer or Rider apps) */}
          <Route path="/admin" element={<AdminCommandCenter />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </WeeOProvider>
  );
}
