import  { Fragment } from "react";
import { Link } from "react-router-dom"; // 1. Import Link
import styles from "./Settings.module.css";

// 2. Add a 'path' property to each item
const settingsItems = [
  {
    id: "account",
    title: "Your Account",
    description:
      "See information about your account, or learn about your account deactivation options.",
    path: "account", // Relative path (becomes /home/settings/account)
    icon: (
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g clipPath="url(#clip0_account)">
          <path d="M15.9997 15.9998C19.6816 15.9998 22.6663 13.0151 22.6663 9.33317C22.6663 5.65127 19.6816 2.6665 15.9997 2.6665C12.3178 2.6665 9.33301 5.65127 9.33301 9.33317C9.33301 13.0151 12.3178 15.9998 15.9997 15.9998Z" />
          <path d="M27.4535 29.3333C27.4535 24.1733 22.3202 20 16.0002 20C9.6802 20 4.54688 24.1733 4.54688 29.3333" />
        </g>
        <defs>
          <clipPath id="clip0_account">
            <rect width="32" height="32" fill="white" />
          </clipPath>
        </defs>
      </svg>
    ),
  },
  {
    id: "language",
    title: "In-Meeting Language",
    description: "Choose your preferred sign and caption languages easily.",
    path: "language",
    icon: (
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M22.6533 11.9463H9.34668" />
        <path d="M16 9.70654V11.9465" />
        <path d="M19.333 11.9199C19.333 17.6533 14.853 22.2932 9.33301 22.2932" />
        <path d="M22.6663 22.2933C20.2663 22.2933 18.1329 21.0133 16.5996 19" />
        <path d="M12.0003 29.3332H20.0003C26.667 29.3332 29.3337 26.6665 29.3337 19.9998V11.9998C29.3337 5.33317 26.667 2.6665 20.0003 2.6665H12.0003C5.33366 2.6665 2.66699 5.33317 2.66699 11.9998V19.9998C2.66699 26.6665 5.33366 29.3332 12.0003 29.3332Z" />
      </svg>
    ),
  },
  {
    id: "appearance",
    title: "Appearance",
    description:
      "Switch between light and dark mode, or follow your system setting.",
    path: "appearance",
    icon: (
      <svg
        width="32"
        height="32"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    ),
  },
  {
    id: "notifications",
    title: "Notifications",
    description:
      "Select the kinds of notifications you get for your activities.",
    path: "notifications",
    icon: (
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M16.0258 3.88037C11.6125 3.88037 8.02581 7.46704 8.02581 11.8804V15.7337C8.02581 16.547 7.67914 17.787 7.26581 18.4804L5.73247 21.027C4.78581 22.6004 5.43914 24.347 7.17247 24.9337C12.9191 26.8537 19.1191 26.8537 24.8658 24.9337C26.4791 24.4004 27.1858 22.4937 26.3058 21.027L24.7725 18.4804C24.3725 17.787 24.0258 16.547 24.0258 15.7337V11.8804C24.0258 7.48037 20.4258 3.88037 16.0258 3.88037Z" />
        <path d="M18.4929 4.26643C18.0796 4.14643 17.6529 4.05309 17.2129 3.99976C15.9329 3.83976 14.7062 3.93309 13.5596 4.26643C13.9462 3.27976 14.9062 2.58643 16.0262 2.58643C17.1462 2.58643 18.1062 3.27976 18.4929 4.26643Z" />
        <path d="M20.0264 25.4136C20.0264 27.6136 18.2264 29.4136 16.0264 29.4136C14.933 29.4136 13.9197 28.9602 13.1997 28.2402C12.4797 27.5202 12.0264 26.5069 12.0264 25.4136" />
      </svg>
    ),
  },
  {
    id: "privacy",
    title: "Privacy",
    description: "Manage what information you share and see on Ishara.",
    path: "privacy",
    icon: (
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13.9869 2.97357L7.33354 5.4669C5.8002 6.04023 4.54688 7.85355 4.54688 9.49355V19.4002C4.54688 20.9735 5.58689 23.0402 6.85356 23.9869L12.5869 28.2669C14.4669 29.6802 17.5602 29.6802 19.4402 28.2669L25.1735 23.9869C26.4402 23.0402 27.4802 20.9735 27.4802 19.4002V9.49355C27.4802 7.85355 26.2269 6.04023 24.6935 5.4669L18.0402 2.97357C16.9069 2.56024 15.0935 2.56024 13.9869 2.97357Z" />
        <path d="M15.9999 14.5601C15.9466 14.5601 15.8799 14.5601 15.8266 14.5601C14.5732 14.5201 13.5732 13.48 13.5732 12.2134C13.5732 10.92 14.6266 9.8667 15.9199 9.8667C17.2133 9.8667 18.2666 10.92 18.2666 12.2134C18.2533 13.4934 17.2533 14.5201 15.9999 14.5601Z" />
        <path d="M13.3467 18.293C12.0667 19.1463 12.0667 20.5463 13.3467 21.3996C14.8001 22.373 17.1867 22.373 18.6401 21.3996C19.9201 20.5463 19.9201 19.1463 18.6401 18.293C17.2001 17.3197 14.8134 17.3197 13.3467 18.293Z" />
      </svg>
    ),
  },
];

export default function Settings() {
  return (
    <Fragment>
      <div className={styles["header-section"]}>
        <h1 className={styles["header-title"]}>Settings</h1>
      </div>

      <section className={styles["settings-list"]}>
        {settingsItems.map((item) => (
          // 3. Render Link instead of article
          <Link
            to={item.path}
            key={item.id}
            className={styles["setting-item"]}
          >
            <div className={styles["setting-icon"]}>{item.icon}</div>
            <div className={styles["setting-text"]}>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          </Link>
        ))}
      </section>
    </Fragment>
  );
}