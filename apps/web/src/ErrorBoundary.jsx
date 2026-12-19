import { Component } from "react";

/** A crash while drawing shows the error and a reload button, instead of a blank page. */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Errore dell'interfaccia:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty-state">
        <h2>Qualcosa si è rotto in questa pagina</h2>
        <pre className="source-pre" style={{ textAlign: "left", maxWidth: 760 }}>{String(this.state.error?.stack || this.state.error)}</pre>
        <button className="primary" onClick={() => window.location.reload()}>Ricarica</button>
      </div>
    );
  }
}
