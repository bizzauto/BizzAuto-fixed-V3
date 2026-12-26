import React, { useState, useEffect } from 'react';
import { Palette, Check, RotateCcw } from 'lucide-react';
import { themes, applyTheme, getThemeById, getStoredTheme, setStoredTheme, Theme } from '../lib/themes';

interface ThemeSelectorProps {
  onSelect?: (themeId: string) => void;
}

const ThemeSelector: React.FC<ThemeSelectorProps> = ({ onSelect }) => {
  const [selectedTheme, setSelectedTheme] = useState<string>(getStoredTheme());
  const [previewTheme, setPreviewTheme] = useState<string | null>(null);

  useEffect(() => {
    const savedTheme = getStoredTheme();
    setSelectedTheme(savedTheme);
    applyTheme(getThemeById(savedTheme));
  }, []);

  const handleSelectTheme = (themeId: string) => {
    setSelectedTheme(themeId);
    setPreviewTheme(null);
    applyTheme(getThemeById(themeId));
    setStoredTheme(themeId);
    onSelect?.(themeId);
  };

  const handlePreview = (themeId: string) => {
    setPreviewTheme(themeId);
    applyTheme(getThemeById(themeId));
  };

  const handleCancelPreview = () => {
    if (previewTheme) {
      applyTheme(getThemeById(selectedTheme));
      setPreviewTheme(null);
    }
  };

  const handleReset = () => handleSelectTheme('default');

  return (
    <div
      className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-100 dark:border-gray-700 p-4 sm:p-6"
      onMouseLeave={handleCancelPreview}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-r from-purple-500 to-pink-500 rounded-lg flex-shrink-0">
            <Palette size={20} className="text-white" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Choose Theme</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">Select a color scheme for your dashboard</p>
          </div>
        </div>
        <button
          onClick={handleReset}
          className="p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors flex-shrink-0"
          title="Reset to default"
        >
          <RotateCcw size={18} />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {themes.map((theme) => (
          <ThemeCard
            key={theme.id}
            theme={theme}
            isSelected={selectedTheme === theme.id}
            isPreviewing={previewTheme === theme.id}
            onSelect={() => handleSelectTheme(theme.id)}
            onPreview={() => handlePreview(theme.id)}
          />
        ))}
      </div>

      <div className="mt-5 p-3 sm:p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-200 dark:border-blue-800">
        <p className="text-xs sm:text-sm text-blue-700 dark:text-blue-400">
          <strong>Tip:</strong> Click on a theme to select it. Your choice is saved automatically and persists across sessions.
        </p>
      </div>
    </div>
  );
};

interface ThemeCardProps {
  theme: Theme;
  isSelected: boolean;
  isPreviewing: boolean;
  onSelect: () => void;
  onPreview: () => void;
}

const ThemeCard: React.FC<ThemeCardProps> = ({ theme, isSelected, isPreviewing, onSelect, onPreview }) => {
  const { colors } = theme;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      className={`relative cursor-pointer rounded-xl overflow-hidden transition-all duration-300 ${
        isSelected
          ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-gray-800 ring-blue-500'
          : isPreviewing
          ? 'ring-2 ring-blue-300'
          : 'hover:shadow-lg'
      }`}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
      onMouseEnter={onPreview}
    >
      {/* Color Preview */}
      <div
        className="h-20 sm:h-24 relative"
        style={{
          background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.secondary} 50%, ${colors.accent} 100%)`,
        }}
      >
        {isSelected && (
          <div className="absolute top-2 right-2 w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-lg">
            <Check size={14} className="text-green-600" />
          </div>
        )}
        <div className="absolute bottom-2 left-2 right-2 flex gap-1">
          <div className="h-2 w-8 rounded" style={{ backgroundColor: colors.bgPrimary + '80' }} />
          <div className="h-2 w-6 rounded" style={{ backgroundColor: colors.bgSecondary + '80' }} />
          <div className="h-2 w-4 rounded" style={{ backgroundColor: colors.accent + '80' }} />
        </div>
      </div>

      {/* Theme Info */}
      <div className="p-2.5 sm:p-3 bg-white dark:bg-gray-800">
        <h4 className="font-medium text-gray-900 dark:text-white text-xs sm:text-sm">{theme.name}</h4>
        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{theme.description}</p>
        <div className="flex gap-1.5 mt-2">
          {[colors.primary, colors.secondary, colors.accent].map((color, i) => (
            <div
              key={i}
              className="w-4 h-4 rounded-full border border-gray-200 dark:border-gray-600"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default ThemeSelector;
