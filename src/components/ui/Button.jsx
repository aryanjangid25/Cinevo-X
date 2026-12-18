import { Link } from 'react-router-dom'

const variants = {
  primary: 'bg-gradient-to-r from-amber to-ember text-ink hover:brightness-110',
  secondary: 'bg-white/10 text-cream backdrop-blur hover:bg-white/20',
  ghost: 'text-muted hover:bg-white/10 hover:text-cream',
}
const sizes = { sm: 'h-9 px-4 text-sm', md: 'h-11 px-5 text-sm', lg: 'h-12 px-6 text-base' }

export default function Button({ to, variant = 'primary', size = 'md', className = '', ...props }) {
  const classes = `inline-flex items-center justify-center gap-2 rounded-full font-bold transition active:scale-95 ${variants[variant]} ${sizes[size]} ${className}`
  return to ? <Link to={to} className={classes} {...props} /> : <button type="button" className={classes} {...props} />
}
