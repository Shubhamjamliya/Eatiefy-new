import { AppShellSkeleton } from "@food/components/ui/loading-skeletons"

export default function Loader() {
  if (typeof window !== 'undefined') {
    const path = window.location.pathname.toLowerCase()
    if (
      path.includes('/terms') ||
      path.includes('/privacy') ||
      path.includes('/support')
    ) {
      return null
    }
    // The skeleton below mimics the customer home screen, so the admin panel gets a plain spinner
    if (/(^|\/)admin(\/|$)/.test(path)) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-neutral-100" role="status" aria-label="Loading">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-neutral-300 border-t-neutral-800" />
        </div>
      )
    }
  }
  return <AppShellSkeleton />
}
