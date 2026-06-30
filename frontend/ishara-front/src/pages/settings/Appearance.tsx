import { Link } from "react-router-dom";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "../../contexts/ThemeContext";
import styles from "./Appearance.module.css";

const options: { value: ThemePreference; title: string; description: string; icon: React.ReactNode }[] = [
  {
    value: "light",
    title: "Light",
    description: "An off-white, bright interface.",
    icon: <Sun size={22} strokeWidth={1.75} />,
  },
  {
    value: "dark",
    title: "Dark",
    description: "The classic dark interface.",
    icon: <Moon size={22} strokeWidth={1.75} />,
  },
  {
    value: "system",
    title: "System",
    description: "Match your device's appearance setting.",
    icon: <Monitor size={22} strokeWidth={1.75} />,
  },
];

export default function Appearance() {
  const { preference, setPreference } = useTheme();

  return (
    <div className={styles["appearance-settings"]}>
      <div className={styles["header-section"]}>
        <Link to="/home/settings" className={styles["back-link"]}>Back to settings</Link>
        <h1 className={styles["header-title"]}>Appearance</h1>
      </div>

      <div className={styles["option-list"]} role="radiogroup" aria-label="Theme">
        {options.map((option) => {
          const selected = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`${styles["option"]} ${selected ? styles["selected"] : ""}`}
              onClick={() => setPreference(option.value)}
            >
              <span className={styles["option-icon"]}>{option.icon}</span>
              <span className={styles["option-text"]}>
                <span className={styles["option-title"]}>{option.title}</span>
                <span className={styles["option-description"]}>{option.description}</span>
              </span>
              {selected && <Check size={20} className={styles["option-check"]} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
