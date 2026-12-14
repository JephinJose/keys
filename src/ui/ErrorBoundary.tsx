import { Component, type ComponentChildren } from 'preact';

interface Props {
  onError: (error: unknown) => void;
  fallback: (retry: () => void) => ComponentChildren;
  children: ComponentChildren;
}

/** A crash in one screen stays in that screen. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  override componentDidCatch(error: unknown): void {
    this.props.onError(error);
    this.setState({ failed: true });
  }

  override render() {
    return this.state.failed ? this.props.fallback(() => this.setState({ failed: false })) : this.props.children;
  }
}
