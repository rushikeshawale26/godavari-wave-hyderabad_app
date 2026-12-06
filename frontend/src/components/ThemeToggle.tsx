import { useState, memo } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'motion/react'
import { Sun, Moon, Laptop } from 'lucide-react'
import { useTheme, type Theme } from '../context/ThemeContext'

interface ThemeToggleProps {
  className?: string
  variant?: 'compact' | 'segmented'
}

const themeOptions: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Laptop },
]

function LightThemeGlyph() {
  return (
    <svg className="theme-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.8v2.1m0 14.2v2.1M2.8 12h2.1m14.2 0h2.1M5.5 5.5 7 7m10 10 1.5 1.5m0-13L17 7M7 17l-1.5 1.5"
        stroke="#C88916"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle
        cx="12"
        cy="12"
        r="4.2"
        fill="#FFF3D1"
        stroke="#C88916"
        strokeWidth="1.5"
      />
      <circle cx="12" cy="12" r="1.6" fill="#E8A51F" />
    </svg>
  )
}

function DarkThemeGlyph() {
  return (
    <svg className="theme-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M19.4 14.5A7.8 7.8 0 0 1 9.5 4.6 8.3 8.3 0 1 0 19.4 14.5Z"
        fill="#EAF2FF"
        stroke="#4775B5"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M17.8 3.2v3m-1.5-1.5h3m-8.1 3.8v1.8m-.9-.9h1.8"
        stroke="#D39A26"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

const ThemeToggle = memo(function ThemeToggle({
  className = '',
  variant = 'compact',
}: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme, toggleTheme } = useTheme()
  const [showTooltip, setShowTooltip] = useState(false)
  const reducedMotion = useReducedMotion()

  const getTooltipLabel = () => {
    if (theme === 'system') {
      return `Theme: System (${resolvedTheme === 'dark' ? 'Dark' : 'Light'})`
    }
    return `Theme: ${theme === 'dark' ? 'Dark Mode' : 'Light Mode'}`
  }

  // Segmented selection variant for settings and mobile navigation
  if (variant === 'segmented') {
    return (
      <div
        className={`theme-segmented-group ${className}`}
        role="radiogroup"
        aria-label="Select website theme"
      >
        {themeOptions.map((option) => {
          const OptionIcon = option.icon
          const isSelected = theme === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`theme-segmented-btn ${isSelected ? 'theme-segmented-btn--active' : ''}`}
              onClick={() => setTheme(option.value)}
            >
              <OptionIcon size={14} className="segmented-icon" />
              <span>{option.label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  const isDark = resolvedTheme === 'dark'

  return (
    <div
      className={`theme-toggle-wrapper ${className}`}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => {
        setShowTooltip(false)
      }}
    >
      <button
        type="button"
        role="switch"
        className="theme-toggle-btn theme-switch"
        onClick={toggleTheme}
        aria-checked={isDark}
        aria-label={`Dark theme is ${isDark ? 'on' : 'off'}. Switch to ${isDark ? 'light' : 'dark'} theme.`}
        title={theme === 'system' ? getTooltipLabel() : undefined}
      >
        <span
          className={`theme-switch-track theme-switch-track--${isDark ? 'dark' : 'light'}`}
          aria-hidden="true"
        >
          <span className="theme-switch-side-icon theme-switch-side-icon--light">
            {isDark && <LightThemeGlyph />}
          </span>
          <span className="theme-switch-side-icon theme-switch-side-icon--dark">
            {!isDark && <DarkThemeGlyph />}
          </span>
          <motion.span
            className="theme-switch-thumb"
            animate={{ x: isDark ? 34 : 0 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 520, damping: 34 }
            }
          >
            {isDark ? <DarkThemeGlyph /> : <LightThemeGlyph />}
          </motion.span>
        </span>
      </button>

      <AnimatePresence>
        {showTooltip && (
          <motion.div
            className="theme-tooltip"
            role="tooltip"
            initial={{ opacity: 0, y: 6, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.95 }}
            transition={{ duration: 0.16 }}
          >
            <span>{getTooltipLabel()}</span>
            <span className="tooltip-hint">&bull; Click to switch theme</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})

export default ThemeToggle
