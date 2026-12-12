// A template is mounted afresh for every page, so each page eases in as it is
// opened from the menu (.page-in in globals.css). The animation leaves nothing
// behind when it ends, so drawers and dialogs inside a page still cover the
// whole window.
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>
}
