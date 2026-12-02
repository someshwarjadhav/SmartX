import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './app/App';
import { AuthProvider } from './context/AuthContext';
import { DataProvider } from './context/DataContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider, bootTheme } from './context/ThemeContext';
import ServerGate from './components/system/ServerGate';
import './styles/index.css';

bootTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          {/* server down -> Maintenance page comes before the login page */}
          <ServerGate>
            <DataProvider>
              <HashRouter>
                <App />
              </HashRouter>
            </DataProvider>
          </ServerGate>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  </StrictMode>,
);
