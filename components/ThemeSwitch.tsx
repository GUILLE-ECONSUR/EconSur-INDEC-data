'use client';
import { useEffect, useState } from 'react';
import { Contrast, Moon, Sun } from 'lucide-react';

const THEMES = [['light', 'Claro', Sun], ['dim', 'Intermedio', Contrast], ['dark', 'Oscuro', Moon]] as const;

export default function ThemeSwitch() {
  const [theme, setTheme] = useState('light');
  useEffect(() => setTheme(document.documentElement.dataset.theme || 'light'), []);
  const choose = (value: string) => {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try { localStorage.setItem('series-ar:tema', value); } catch {}
  };
  return (
    <div className="theme-switch" role="group" aria-label="Tema de la pantalla">
      {THEMES.map(([value, text, Icon]) => (
        <button key={value} className={theme === value ? 'active' : ''} aria-pressed={theme === value} title={`Modo ${text.toLowerCase()}`} onClick={() => choose(value)}>
          <Icon size={13} /> <span>{text}</span>
        </button>
      ))}
    </div>
  );
}
