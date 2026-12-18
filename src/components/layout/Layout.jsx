import { Suspense } from 'react'
import { Outlet, ScrollRestoration } from 'react-router-dom'
import Navbar from './Navbar'
import Footer from './Footer'
import LoadingSkeleton from '../ui/LoadingSkeleton'

export default function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-amber focus:p-3 focus:text-ink">Skip to content</a>
      <Navbar />
      <main id="content" className="flex-1">
        <Suspense fallback={<LoadingSkeleton />}><Outlet /></Suspense>
      </main>
      <Footer />
      <ScrollRestoration />
    </div>
  )
}
