import { Component, type ReactNode } from 'react';
import { reportError } from '../lib/errlog';

/** Last line of defence: a render error shows a reload screen instead of a blank page, and is reported (src/lib/errlog.ts). */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { reportError('react', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen">
        <p>Something went wrong.</p>
        <button className="btn box" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
