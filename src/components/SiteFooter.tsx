import { Link } from "@tanstack/react-router";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/legal";

export function SiteFooter() {
  return (
    <footer className="border-t border-border px-4 py-6">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span>&copy; {new Date().getFullYear()} {SITE_NAME}</span>
        <Link to="/learn" className="font-bold hover:text-foreground">Guides</Link>
        <Link to="/privacy" className="font-bold hover:text-foreground">Privacy</Link>
        <Link to="/terms" className="font-bold hover:text-foreground">Terms</Link>
        <a href={`mailto:${CONTACT_EMAIL}`} className="font-bold hover:text-foreground">Contact</a>
      </div>
    </footer>
  );
}
