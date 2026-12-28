import { Component, type ErrorInfo, Fragment, type ReactNode } from "react";

import * as styles from "./WebGLCanvasErrorBoundary.css";
import {
  WebGLFallbackCard,
  type WebGLFallbackVariant,
} from "./WebGLFallbackCard";

export type WebGLCanvasBoundaryVariant = WebGLFallbackVariant | "silent";

export interface WebGLCanvasErrorBoundaryProps {
  children: ReactNode;
  variant?: WebGLCanvasBoundaryVariant;
  fallback?: ReactNode | ((props: { onRetry: () => void }) => ReactNode);
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface WebGLCanvasErrorBoundaryState {
  hasError: boolean;
  retryKey: number;
}

export class WebGLCanvasErrorBoundary extends Component<
  WebGLCanvasErrorBoundaryProps,
  WebGLCanvasErrorBoundaryState
> {
  state: WebGLCanvasErrorBoundaryState = {
    hasError: false,
    retryKey: 0,
  };

  static getDerivedStateFromError(): Partial<WebGLCanvasErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(
      "[WebGLCanvasErrorBoundary] Isolated 3D canvas error:",
      error,
      errorInfo,
    );
    this.props.onError?.(error, errorInfo);
  }

  private handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      const { fallback, variant = "map" } = this.props;
      if (fallback !== undefined) {
        return typeof fallback === "function"
          ? fallback({ onRetry: this.handleRetry })
          : fallback;
      }

      if (variant === "silent") {
        return <div className={styles.silentBackdrop} aria-hidden="true" />;
      }

      return (
        <WebGLFallbackCard
          variant={variant}
          reason="init-failed"
          onRetry={this.handleRetry}
        />
      );
    }

    return <Fragment key={this.state.retryKey}>{this.props.children}</Fragment>;
  }
}
