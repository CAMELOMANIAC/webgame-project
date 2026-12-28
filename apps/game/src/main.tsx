import "./main.css";
import "./styles/global.css";

import { createHashHistory, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { SystemFaultScreen } from "@/components/common/SystemFaultScreen";

import App from "./app";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultNotFoundComponent: () => (
    <SystemFaultScreen
      kind="not-found"
      onReturnBase={() => {
        void router.navigate({ to: "/base", replace: true });
      }}
    />
  ),
  defaultErrorComponent: ({ error, reset }) => (
    <SystemFaultScreen
      kind="route-error"
      error={error}
      onReturnBase={() => {
        reset();
        void router.navigate({ to: "/base", replace: true });
      }}
    />
  ),
  context: { moveDirection: "right" },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
