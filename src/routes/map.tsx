import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/map")({
  beforeLoad: () => {
    if (typeof window === "undefined") throw redirect({ to: "/", replace: true });
  },
  component: () => <Navigate to="/" replace />,
});
