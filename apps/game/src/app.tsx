import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { type AnyRouter, RouterProvider } from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import { useState } from "react";

import { pushStatusToast } from "@/utils/hooks/useToast";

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
        const message =
          error instanceof Error && error.message.trim()
            ? error.message
            : "요청을 처리하지 못했습니다.";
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
    <>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <TanStackRouterDevtools router={router} />
      </QueryClientProvider>
    </>
  );
};

export default App;
