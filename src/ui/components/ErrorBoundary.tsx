/**
 * If a screen crashes, show what happened and a way out instead of a blank page.
 * The save itself is safe: the worker saves to IndexedDB after every action, so a
 * screen error never loses progress.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Screen error:", error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    // Moving to another page clears the error, so one broken screen doesn't block the rest.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-xl px-6 py-16">
        <p className="label text-accent">Something went wrong</p>
        <h1 className="mt-2 text-4xl">This screen hit an error</h1>
        <p className="mt-4 text-muted">
          Your save is safe: it is stored after every action. Reload the page to carry on, or go back to the title
          screen.
        </p>
        <pre className="mt-4 whitespace-pre-wrap rounded-md bg-raised p-3 text-xs text-dim">{this.state.error.message}</pre>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
          <a className="btn" href="/">Title screen</a>
        </div>
      </div>
    );
  }
}
