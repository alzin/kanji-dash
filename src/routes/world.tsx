import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/world")({
  beforeLoad: () => {
    if (typeof window === "undefined") throw redirect({ to: "/", replace: true });
  },
  component: () => <Navigate to="/" replace />,
});
