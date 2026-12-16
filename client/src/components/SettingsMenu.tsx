import { Menu, MenuButton, MenuItems, MenuItem } from "@headlessui/react";
import { List, FloppyDisk, ClockClockwise, Fire, Cloud, Sparkle, ArrowsClockwise, ClipboardText, Sun, Moon } from "@phosphor-icons/react";
import type { TTheme } from "../utils/theme";

type TProps = {
  onBackup: () => void;
  onRestore: () => void;
  onClear: () => void;
  onToggleSync: () => void;
  onToggleAskAI?: () => void;
  onCopyForAI: () => void;
  // Present only while this device still stores its data in the old JSON format.
  onConvertFormat?: () => void;
  theme: TTheme;
  onToggleTheme: () => void;
  entryCount: number;
};

export const SettingsMenu = ({
  onBackup,
  onRestore,
  onClear,
  onToggleSync,
  onToggleAskAI,
  onCopyForAI,
  onConvertFormat,
  theme,
  onToggleTheme,
  entryCount,
}: TProps) => {
  const handleClear = () => {
    const confirmed = window.confirm(
      `Are you sure? This will delete ${entryCount} ${entryCount === 1 ? "entry" : "entries"}.`
    );
    if (confirmed) {
      onClear();
    }
  };

  return (
    <Menu as="div" className="settings-menu">
      <MenuButton className="settings-menu__trigger">
        <List weight="bold" aria-hidden="true" />
        <span className="sr-only">Settings menu</span>
      </MenuButton>

      <MenuItems className="settings-menu__items">
        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
              onClick={onToggleSync}
            >
              <Cloud weight="bold" />
              <span>Cloud Sync</span>
            </button>
          )}
        </MenuItem>

        {onToggleAskAI && (
          <MenuItem>
            {({ focus }) => (
              <button
                type="button"
                className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
                onClick={onToggleAskAI}
              >
                <Sparkle weight="bold" />
                <span>Ask AI</span>
              </button>
            )}
          </MenuItem>
        )}

        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
              onClick={onCopyForAI}
            >
              <ClipboardText weight="bold" />
              <span>Copy for AI</span>
            </button>
          )}
        </MenuItem>

        <div className="settings-menu__separator" />

        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
              onClick={onToggleTheme}
            >
              {theme === "dark" ? <Sun weight="bold" /> : <Moon weight="bold" />}
              <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
            </button>
          )}
        </MenuItem>

        <div className="settings-menu__separator" />

        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
              onClick={onBackup}
            >
              <FloppyDisk weight="bold" />
              <span>Backup</span>
            </button>
          )}
        </MenuItem>

        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
              onClick={onRestore}
            >
              <ClockClockwise weight="bold" />
              <span>Restore</span>
            </button>
          )}
        </MenuItem>

        {onConvertFormat && (
          <MenuItem>
            {({ focus }) => (
              <button
                type="button"
                className={`settings-menu__item ${focus ? "settings-menu__item--active" : ""}`}
                onClick={onConvertFormat}
              >
                <ArrowsClockwise weight="bold" />
                <span>Convert to CSV</span>
              </button>
            )}
          </MenuItem>
        )}

        <div className="settings-menu__separator" />

        <MenuItem>
          {({ focus }) => (
            <button
              type="button"
              className={`settings-menu__item settings-menu__item--danger ${focus ? "settings-menu__item--active" : ""}`}
              onClick={handleClear}
            >
              <Fire weight="bold" />
              <span>Clear</span>
            </button>
          )}
        </MenuItem>
      </MenuItems>
    </Menu>
  );
};
