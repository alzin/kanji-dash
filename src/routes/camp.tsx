import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/camp")({
  beforeLoad: () => {
    if (typeof window === "undefined") throw redirect({ to: "/", search: { panel: "camp" }, replace: true });
  },
  component: () => <Navigate to="/" search={{ panel: "camp" }} replace />,
});
