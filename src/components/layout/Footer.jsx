import { Link } from 'react-router-dom'
import Logo from './Logo'
import { navLinks } from './navLinks'
import TmdbAttribution from './TmdbAttribution'
import { useAuth } from '../../context/AuthContext'

const signedOut = [{ to: '/search', label: 'Search' }, { to: '/login', label: 'Log in' }, { to: '/signup', label: 'Sign up' }]
const signedIn = [{ to: '/search', label: 'Search' }, { to: '/profile', label: 'Profile' }]

const Column = ({ title, links }) => (
  <nav aria-label={title}>
    <h2 className="mb-3 text-sm font-bold">{title}</h2>
    <ul className="space-y-2 text-sm text-muted">
      {links.map((l) => <li key={l.to}><Link to={l.to} className="hover:text-amber">{l.label}</Link></li>)}
    </ul>
  </nav>
)

export default function Footer() {
  const { user } = useAuth()
  return (
    <footer className="mt-16 border-t border-line bg-surface/50">
      <div className="container-page grid gap-8 py-10 sm:grid-cols-[2fr_1fr_1fr]">
        <div>
          <Logo full />
          <p className="mt-3 max-w-sm text-sm text-muted">Your universe of stories.</p>
          <TmdbAttribution />
        </div>
        <Column title="Browse" links={navLinks} />
        <Column title="Account" links={user ? signedIn : signedOut} />
      </div>
      <p className="container-page pb-8 text-xs text-muted">© {new Date().getFullYear()} Cinevo-X</p>
    </footer>
  )
}
