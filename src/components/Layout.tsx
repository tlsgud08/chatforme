import { Outlet } from 'react-router-dom';

export default function Layout() {
  return (
    <div className="app-layout mx-auto flex h-full max-w-app flex-col bg-bg">
      <main className="app-main min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
