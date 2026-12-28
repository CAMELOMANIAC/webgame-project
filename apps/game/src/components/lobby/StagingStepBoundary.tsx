import { Component, type ReactNode } from "react";

import { QueryRecoveryPanel } from "@/components/common/QueryRecoveryPanel";
import * as styles from "@/routes/base/staging.css";

interface StagingStepBoundaryProps {
  resetKey: string | number;
  errorTitle: string;
  onRetry: () => void;
  children: ReactNode;
}

interface StagingStepBoundaryState {
  hasError: boolean;
}

export class StagingStepBoundary extends Component<
  StagingStepBoundaryProps,
  StagingStepBoundaryState
> {
  state: StagingStepBoundaryState = { hasError: false };

  static getDerivedStateFromError(): StagingStepBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: StagingStepBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
    this.props.onRetry();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className={styles.contentArea}>
          <QueryRecoveryPanel
            title={this.props.errorTitle}
            description="네트워크 상태를 확인한 뒤 다시 시도해 주세요."
            retryLabel="다시 불러오기"
            onRetry={this.handleRetry}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
