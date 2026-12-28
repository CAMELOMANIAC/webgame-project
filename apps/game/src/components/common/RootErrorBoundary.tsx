import { getDefaultStore } from "jotai";
import { Component, type ErrorInfo, type ReactNode } from "react";

import {
  faultRecoveryModeAtom,
  isCombatAtom,
  isNavigatingAtom,
} from "@/atoms/raidAtom";

import { SystemFaultScreen } from "./SystemFaultScreen";

export interface RootErrorBoundaryProps {
  children: ReactNode;
  onReturnBase?: () => void;
}

interface RootErrorBoundaryState {
  hasError: boolean;
  error: unknown;
  capturedAt: Date | null;
}

export class RootErrorBoundary extends Component<
  RootErrorBoundaryProps,
  RootErrorBoundaryState
> {
  state: RootErrorBoundaryState = {
    hasError: false,
    error: null,
    capturedAt: null,
  };

  static getDerivedStateFromError(error: unknown): RootErrorBoundaryState {
    return {
      hasError: true,
      error,
      capturedAt: new Date(),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(
      "[RootErrorBoundary] Unhandled render error:",
      error,
      errorInfo,
    );
  }

  private handleReturnBase = () => {
    const store = getDefaultStore();
    store.set(faultRecoveryModeAtom, true);
    store.set(isCombatAtom, false);
    store.set(isNavigatingAtom, false);
    if (typeof window !== "undefined") {
      window.location.hash = "#/base";
    }
    this.props.onReturnBase?.();
    this.setState({
      hasError: false,
      error: null,
      capturedAt: null,
    });
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <SystemFaultScreen
          kind="runtime-error"
          error={this.state.error}
          capturedAt={this.state.capturedAt ?? undefined}
          onReturnBase={this.handleReturnBase}
          onReload={this.handleReload}
        />
      );
    }

    return this.props.children;
  }
}
