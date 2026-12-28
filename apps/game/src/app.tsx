import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { type AnyRouter, RouterProvider } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import { useState } from "react";

import { RootErrorBoundary } from "@/components/common/RootErrorBoundary";
import { pushStatusToast } from "@/utils/hooks/useToast";
import { getLocalizedErrorMessage } from "@/utils/request";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      suppressErrorToast?: boolean;
      errorToastKey?: string;
    };
  }
}

function createQueryClient() {
  return new QueryClient({
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        const meta = mutation.options.meta;
        if (meta?.suppressErrorToast) return;
        const message = getLocalizedErrorMessage(
          error,
          "요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.",
        );
        pushStatusToast("negative", message, {
          key: meta?.errorToastKey,
        });
      },
    }),
  });
}

const App = ({ router }: { router: AnyRouter }) => {
  const [queryClient] = useState(createQueryClient);

  return (
    <RootErrorBoundary
      onReturnBase={() => {
        try {
          void router.navigate({ to: "/base", replace: true });
        } catch {
          // Hash fallback is already applied by RootErrorBoundary
        }
      }}
    >
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <TanStackRouterDevtools router={router} />
      </QueryClientProvider>
    </RootErrorBoundary>
  );
};

export default App;
