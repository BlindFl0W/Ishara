import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation, Link } from "react-router-dom";
import styles from "./MeetingRoom.module.css"; // Now scoped as object
// --- SVG CONSTANTS (Extracted from Vanilla JS) ---

const Share_Screen_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M7.5 8.33301L10 5.83301L12.5 8.33301"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10 10.833V5.83301"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16.6665 2.5H3.33317C2.4127 2.5 1.6665 3.24619 1.6665 4.16667V12.5C1.6665 13.4205 2.4127 14.1667 3.33317 14.1667H16.6665C17.587 14.1667 18.3332 13.4205 18.3332 12.5V4.16667C18.3332 3.24619 17.587 2.5 16.6665 2.5Z"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10 14.167V17.5003"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.6665 17.5H13.3332"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const MIC_ON_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M10 15.833V18.333"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.8332 8.33301V9.99967C15.8332 11.5468 15.2186 13.0305 14.1246 14.1245C13.0307 15.2184 11.5469 15.833 9.99984 15.833C8.45274 15.833 6.96901 15.2184 5.87505 14.1245C4.78109 13.0305 4.1665 11.5468 4.1665 9.99967V8.33301"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12.5 4.16699C12.5 2.78628 11.3807 1.66699 10 1.66699C8.61929 1.66699 7.5 2.78628 7.5 4.16699V10.0003C7.5 11.381 8.61929 12.5003 10 12.5003C11.3807 12.5003 12.5 11.381 12.5 10.0003V4.16699Z"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const MIC_OFF_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M12 19V22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14.9998 9.33999V4.99999C14.9958 4.32636 14.7651 3.6737 14.345 3.14711C13.9249 2.62053 13.3397 2.25066 12.6838 2.09708C12.0279 1.94349 11.3394 2.01514 10.7292 2.30046C10.119 2.58579 9.62253 3.06819 9.31982 3.66999"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16.95 16.95C15.971 17.9291 14.7237 18.5958 13.3658 18.866C12.0078 19.1361 10.6003 18.9975 9.32115 18.4676C8.042 17.9378 6.94872 17.0405 6.17955 15.8893C5.41039 14.738 4.9999 13.3845 5 12V10"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M18.8901 13.23C18.963 12.824 18.9998 12.4124 19.0001 12V10"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M2 2L22 22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9 9V12C9.00052 12.593 9.17675 13.1725 9.50643 13.6653C9.83611 14.1582 10.3045 14.5423 10.8523 14.7691C11.4002 14.996 12.0029 15.0554 12.5845 14.9399C13.1661 14.8243 13.7005 14.539 14.12 14.12"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CAM_ON_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M13.3335 10.8334L17.686 13.7351C17.7487 13.7768 17.8216 13.8008 17.8969 13.8044C17.9722 13.808 18.0471 13.7911 18.1135 13.7555C18.1799 13.7199 18.2355 13.667 18.2742 13.6024C18.313 13.5377 18.3335 13.4638 18.3335 13.3884V6.55839C18.3335 6.48508 18.3142 6.41306 18.2775 6.3496C18.2408 6.28614 18.188 6.23349 18.1244 6.19697C18.0608 6.16045 17.9887 6.14136 17.9154 6.1416C17.8421 6.14185 17.7702 6.16144 17.7068 6.19839L13.3335 8.75006"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M11.6665 5H3.33317C2.4127 5 1.6665 5.74619 1.6665 6.66667V13.3333C1.6665 14.2538 2.4127 15 3.33317 15H11.6665C12.587 15 13.3332 14.2538 13.3332 13.3333V6.66667C13.3332 5.74619 12.587 5 11.6665 5Z"
      stroke="#FAFBFC"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CAM_OFF_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M13.3335 10.8334L17.686 13.7351C17.7487 13.7768 17.8216 13.8008 17.8969 13.8044C17.9722 13.808 18.0471 13.7911 18.1135 13.7555C18.1799 13.7199 18.2355 13.667 18.2742 13.6024C18.313 13.5377 18.3335 13.4638 18.3335 13.3884V6.55839C18.3335 6.48508 18.3142 6.41306 18.2775 6.3496C18.2408 6.28614 18.188 6.23349 18.1244 6.19697C18.0608 6.16045 17.9887 6.14136 17.9154 6.1416C17.8421 6.14185 17.7702 6.16144 17.7068 6.19839L13.3335 8.75006"
      stroke="#FAFBFC"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M11.6665 5H3.33317C2.4127 5 1.6665 5.74619 1.6665 6.66667V13.3333C1.6665 14.2538 2.4127 15 3.33317 15H11.6665C12.587 15 13.3332 14.2538 13.3332 13.3333V6.66667C13.3332 5.74619 12.587 5 11.6665 5Z"
      stroke="#FAFBFC"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <path
      d="M2 2L22 22"
      stroke="#FAFBFC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const Raise_Hand_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M14.9998 9.16634V4.99967C14.9998 4.55765 14.8242 4.13372 14.5117 3.82116C14.1991 3.5086 13.7752 3.33301 13.3332 3.33301C12.8911 3.33301 12.4672 3.5086 12.1547 3.82116C11.8421 4.13372 11.6665 4.55765 11.6665 4.99967"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M11.6668 8.33366V3.33366C11.6668 2.89163 11.4912 2.46771 11.1787 2.15515C10.8661 1.84259 10.4422 1.66699 10.0002 1.66699C9.55814 1.66699 9.13421 1.84259 8.82165 2.15515C8.50909 2.46771 8.3335 2.89163 8.3335 3.33366V5.00033"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M8.33333 8.74967V4.99967C8.33333 4.55765 8.15774 4.13372 7.84518 3.82116C7.53262 3.5086 7.10869 3.33301 6.66667 3.33301C6.22464 3.33301 5.80072 3.5086 5.48816 3.82116C5.17559 4.13372 5 4.55765 5 4.99967V11.6663"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14.9999 6.66667C14.9999 6.22464 15.1755 5.80072 15.4881 5.48816C15.8006 5.17559 16.2246 5 16.6666 5C17.1086 5 17.5325 5.17559 17.8451 5.48816C18.1577 5.80072 18.3333 6.22464 18.3333 6.66667V11.6667C18.3333 13.4348 17.6309 15.1305 16.3806 16.3807C15.1304 17.631 13.4347 18.3333 11.6666 18.3333H9.99992C7.66659 18.3333 6.24992 17.6167 5.00826 16.3833L2.00826 13.3833C1.72154 13.0658 1.56791 12.6501 1.57919 12.2225C1.59047 11.7948 1.7658 11.3878 2.06886 11.0858C2.37192 10.7838 2.77951 10.6099 3.20723 10.6002C3.63496 10.5904 4.05006 10.7455 4.36659 11.0333L5.83326 12.5"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const Reactions_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M9.99984 18.3337C14.6022 18.3337 18.3332 14.6027 18.3332 10.0003C18.3332 5.39795 14.6022 1.66699 9.99984 1.66699C5.39746 1.66699 1.6665 5.39795 1.6665 10.0003C1.6665 14.6027 5.39746 18.3337 9.99984 18.3337Z"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.6665 11.667C6.6665 11.667 7.9165 13.3337 9.99984 13.3337C12.0832 13.3337 13.3332 11.667 13.3332 11.667"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M7.5 7.5H7.50833"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12.5 7.5H12.5083"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CaptionsIcon = (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <path
      d="M13.0165 9.16667H4.99984C4.5396 9.16667 4.1665 8.79357 4.1665 8.33333C4.1665 7.8731 4.5396 7.5 4.99984 7.5H13.0165C13.4767 7.5 13.8498 7.8731 13.8498 8.33333C13.8498 8.79357 13.4767 9.16667 13.0165 9.16667Z"
      fill="#FAFBFC"
    />
    <path
      d="M4.99984 11.6667H15.6832C16.1434 11.6667 16.5165 12.0398 16.5165 12.5C16.5165 12.9602 16.1434 13.3333 15.6832 13.3333H4.99984C4.5396 13.3333 4.1665 12.9602 4.1665 12.5C4.1665 12.0398 4.5396 11.6667 4.99984 11.6667Z"
      fill="#FAFBFC"
    />
  </svg>
);

const SettingsIcon = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M8.05893 3.44712C8.10485 2.96407 8.32921 2.51549 8.68818 2.18902C9.04716 1.86255 9.51495 1.68164 10.0002 1.68164C10.4854 1.68164 10.9532 1.86255 11.3122 2.18902C11.6712 2.51549 11.8955 2.96407 11.9414 3.44712C11.969 3.75916 12.0714 4.05997 12.2399 4.32407C12.4084 4.58817 12.638 4.80779 12.9093 4.96435C13.1807 5.12091 13.4857 5.20979 13.7987 5.22347C14.1116 5.23715 14.4233 5.17523 14.7073 5.04295C15.1482 4.84277 15.6478 4.8138 16.1089 4.96169C16.57 5.10958 16.9596 5.42374 17.2019 5.84304C17.4441 6.26233 17.5217 6.75676 17.4195 7.23009C17.3173 7.70343 17.0426 8.1218 16.6489 8.40378C16.3926 8.58366 16.1833 8.82262 16.0389 9.10047C15.8944 9.37832 15.819 9.68687 15.819 10C15.819 10.3132 15.8944 10.6217 16.0389 10.8996C16.1833 11.1774 16.3926 11.4164 16.6489 11.5963C17.0426 11.8783 17.3173 12.2966 17.4195 12.77C17.5217 13.2433 17.4441 13.7377 17.2019 14.157C16.9596 14.5763 16.57 14.8905 16.1089 15.0384C15.6478 15.1863 15.1482 15.1573 14.7073 14.9571C14.4233 14.8248 14.1116 14.7629 13.7987 14.7766C13.4857 14.7903 13.1807 14.8792 12.9093 15.0357C12.638 15.1923 12.4084 15.4119 12.2399 15.676C12.0714 15.9401 11.969 16.2409 11.9414 16.553C11.8955 17.036 11.6712 17.4846 11.3122 17.8111C10.9532 18.1375 10.4854 18.3184 10.0002 18.3184C9.51495 18.3184 9.04716 18.1375 8.68818 17.8111C8.32921 17.4846 8.10485 17.036 8.05893 16.553C8.03139 16.2408 7.92901 15.9399 7.76049 15.6757C7.59196 15.4115 7.36224 15.1918 7.09079 15.0352C6.81934 14.8786 6.51416 14.7898 6.20108 14.7762C5.88801 14.7626 5.57627 14.8247 5.29227 14.9571C4.85134 15.1573 4.3517 15.1863 3.8906 15.0384C3.42949 14.8905 3.03991 14.5763 2.79767 14.157C2.55543 13.7377 2.47786 13.2433 2.58007 12.77C2.68227 12.2966 2.95693 11.8783 3.3506 11.5963C3.60695 11.4164 3.81621 11.1774 3.96067 10.8996C4.10514 10.6217 4.18056 10.3132 4.18056 10C4.18056 9.68687 4.10514 9.37832 3.96067 9.10047C3.81621 8.82262 3.60695 8.58366 3.3506 8.40378C2.95749 8.12166 2.68331 7.70345 2.58135 7.23044C2.47939 6.75743 2.55694 6.2634 2.79892 5.84438C3.0409 5.42536 3.43003 5.11127 3.89067 4.96315C4.35132 4.81504 4.85059 4.84348 5.29143 5.04295C5.5754 5.17523 5.88705 5.23715 6.20002 5.22347C6.51298 5.20979 6.81804 5.12091 7.08938 4.96435C7.36072 4.80779 7.59034 4.58817 7.75882 4.32407C7.9273 4.05997 8.02967 3.75916 8.05727 3.44712"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10 12.5C11.3807 12.5 12.5 11.3807 12.5 10C12.5 8.61929 11.3807 7.5 10 7.5C8.61929 7.5 7.5 8.61929 7.5 10C7.5 11.3807 8.61929 12.5 10 12.5Z"
      stroke="#FAFBFC"
      strokeWidth="1.33333"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const MoreOptionsIcon = (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
    <path
      d="M8.33333 5.00001H11.6667C12.1269 5.00001 12.5 4.62691 12.5 4.16668C12.5 3.70644 12.1269 3.33334 11.6667 3.33334H8.33333C7.8731 3.33334 7.5 3.70644 7.5 4.16668C7.5 4.62691 7.8731 5.00001 8.33333 5.00001Z"
      fill="#FAFBFC"
    />
    <path
      d="M11.6667 9.16668H8.33333C7.8731 9.16668 7.5 9.53977 7.5 10C7.5 10.4602 7.8731 10.8333 8.33333 10.8333H11.6667C12.1269 10.8333 12.5 10.4602 12.5 10C12.5 9.53977 12.1269 9.16668 11.6667 9.16668Z"
      fill="#FAFBFC"
    />
    <path
      d="M11.6667 15H8.33333C7.8731 15 7.5 15.3731 7.5 15.8333C7.5 16.2936 7.8731 16.6667 8.33333 16.6667H11.6667C12.1269 16.6667 12.5 16.2936 12.5 15.8333C12.5 15.3731 12.1269 15 11.6667 15Z"
      fill="#FAFBFC"
    />
  </svg>
);

const EndCallIcon = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M14.5415 18.9587C13.5998 18.9587 12.6082 18.7337 11.5832 18.3003C10.5832 17.8753 9.57484 17.292 8.5915 16.5837C7.6165 15.867 6.67484 15.067 5.78317 14.192C4.89984 13.3003 4.09984 12.3587 3.3915 11.392C2.67484 10.392 2.09984 9.39199 1.6915 8.42533C1.25817 7.39199 1.0415 6.39199 1.0415 5.45033C1.0415 4.80033 1.15817 4.18366 1.38317 3.60866C1.6165 3.01699 1.9915 2.46699 2.49984 1.99199C3.1415 1.35866 3.87484 1.04199 4.65817 1.04199C4.98317 1.04199 5.3165 1.11699 5.59984 1.25033C5.92484 1.40033 6.19984 1.62533 6.39984 1.92533L8.33317 4.65033C8.50817 4.89199 8.6415 5.12533 8.73317 5.35866C8.8415 5.60866 8.89984 5.85866 8.89984 6.10033C8.89984 6.41699 8.80817 6.72533 8.63317 7.01699C8.50817 7.24199 8.3165 7.48366 8.07484 7.72533L7.50817 8.31699C7.5165 8.34199 7.52484 8.35866 7.53317 8.37533C7.63317 8.55033 7.83317 8.85033 8.2165 9.30033C8.62484 9.76699 9.00817 10.192 9.3915 10.5837C9.88317 11.067 10.2915 11.4503 10.6748 11.767C11.1498 12.167 11.4582 12.367 11.6415 12.4587L11.6248 12.5003L12.2332 11.9003C12.4915 11.642 12.7415 11.4503 12.9832 11.3253C13.4415 11.042 14.0248 10.992 14.6082 11.2337C14.8248 11.3253 15.0582 11.4503 15.3082 11.6253L18.0748 13.592C18.3832 13.8003 18.6082 14.067 18.7415 14.3837C18.8665 14.7003 18.9248 14.992 18.9248 15.2837C18.9248 15.6837 18.8332 16.0837 18.6582 16.4587C18.4832 16.8337 18.2665 17.1587 17.9915 17.4587C17.5165 17.9837 16.9998 18.3587 16.3998 18.6003C15.8248 18.8337 15.1998 18.9587 14.5415 18.9587ZM4.65817 2.29199C4.19984 2.29199 3.77484 2.49199 3.3665 2.89199C2.98317 3.25033 2.7165 3.64199 2.54984 4.06699C2.37484 4.50033 2.2915 4.95866 2.2915 5.45033C2.2915 6.22533 2.47484 7.06699 2.8415 7.93366C3.2165 8.81699 3.7415 9.73366 4.40817 10.6503C5.07484 11.567 5.83317 12.4587 6.6665 13.3003C7.49984 14.1253 8.39984 14.892 9.32484 15.567C10.2248 16.2253 11.1498 16.7587 12.0665 17.142C13.4915 17.7503 14.8248 17.892 15.9248 17.4337C16.3498 17.2587 16.7248 16.992 17.0665 16.6087C17.2582 16.4003 17.4082 16.1753 17.5332 15.9087C17.6332 15.7003 17.6832 15.4837 17.6832 15.267C17.6832 15.1337 17.6582 15.0003 17.5915 14.8503C17.5665 14.8003 17.5165 14.7087 17.3582 14.6003L14.5915 12.6337C14.4248 12.517 14.2748 12.4337 14.1332 12.3753C13.9498 12.3003 13.8748 12.2253 13.5915 12.4003C13.4248 12.4837 13.2748 12.6087 13.1082 12.7753L12.4748 13.4003C12.1498 13.717 11.6498 13.792 11.2665 13.6503L11.0415 13.5503C10.6998 13.367 10.2998 13.0837 9.85817 12.7087C9.45817 12.367 9.02484 11.967 8.49984 11.4503C8.0915 11.0337 7.68317 10.592 7.25817 10.1003C6.8665 9.64199 6.58317 9.25033 6.40817 8.92533L6.30817 8.67533C6.25817 8.48366 6.2415 8.37533 6.2415 8.25866C6.2415 7.95866 6.34984 7.69199 6.55817 7.48366L7.18317 6.83366C7.34984 6.66699 7.47484 6.50866 7.55817 6.36699C7.62484 6.25866 7.64984 6.16699 7.64984 6.08366C7.64984 6.01699 7.62484 5.91699 7.58317 5.81699C7.52484 5.68366 7.43317 5.53366 7.3165 5.37533L5.38317 2.64199C5.29984 2.52533 5.19984 2.44199 5.07484 2.38366C4.9415 2.32533 4.79984 2.29199 4.65817 2.29199ZM11.6248 12.5087L11.4915 13.0753L11.7165 12.492C11.6748 12.4837 11.6415 12.492 11.6248 12.5087Z"
      fill="#FAFBFC"
    />
  </svg>
);

const Participants_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g clipPath="url(#clip0_337_764)">
      <mask
        id="mask0_337_764"
        style={{ maskType: "luminance" }}
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="20"
        height="20"
      >
        <path d="M20 0H0V20H20V0Z" fill="white" />
      </mask>
      <g mask="url(#mask0_337_764)">
        <path
          d="M7.49984 1.66699C5.3165 1.66699 3.5415 3.44199 3.5415 5.62533C3.5415 7.76699 5.2165 9.50033 7.39984 9.57533C7.4665 9.56699 7.53317 9.56699 7.58317 9.57533C7.59984 9.57533 7.60817 9.57533 7.62484 9.57533C7.63317 9.57533 7.63317 9.57533 7.6415 9.57533C9.77484 9.50033 11.4498 7.76699 11.4582 5.62533C11.4582 3.44199 9.68317 1.66699 7.49984 1.66699Z"
          fill="#D4D8DF"
        />
        <path
          d="M11.7333 11.7924C9.40833 10.2424 5.61663 10.2424 3.27497 11.7924C2.21663 12.5007 1.6333 13.459 1.6333 14.484C1.6333 15.509 2.21663 16.459 3.26663 17.159C4.4333 17.9424 5.96663 18.334 7.49997 18.334C9.03333 18.334 10.5667 17.9424 11.7333 17.159C12.7833 16.4507 13.3667 15.5007 13.3667 14.4674C13.3583 13.4424 12.7833 12.4924 11.7333 11.7924Z"
          fill="#D4D8DF"
        />
        <path
          d="M16.6583 6.11708C16.7916 7.73374 15.6416 9.15041 14.05 9.34208C14.0416 9.34208 14.0416 9.34208 14.0333 9.34208H14.0083C13.9583 9.34208 13.9083 9.34208 13.8666 9.35874C13.0583 9.40041 12.3166 9.14208 11.7583 8.66708C12.6166 7.90041 13.1083 6.75041 13.0083 5.50041C12.95 4.82541 12.7166 4.20874 12.3666 3.68374C12.6833 3.52541 13.05 3.42541 13.425 3.39208C15.0583 3.25041 16.5166 4.46708 16.6583 6.11708Z"
          fill="#D4D8DF"
        />
        <path
          d="M18.3249 13.8257C18.2582 14.634 17.7415 15.334 16.8749 15.809C16.0415 16.2673 14.9915 16.484 13.9499 16.459C14.5499 15.9173 14.8999 15.2423 14.9665 14.5257C15.0499 13.4923 14.5582 12.5007 13.5749 11.709C13.0165 11.2673 12.3665 10.9173 11.6582 10.659C13.4999 10.1257 15.8165 10.484 17.2415 11.634C18.0082 12.2507 18.3999 13.0257 18.3249 13.8257Z"
          fill="#D4D8DF"
        />
      </g>
    </g>
    <defs>
      <clipPath id="clip0_337_764">
        <rect width="20" height="20" fill="white" />
      </clipPath>
    </defs>
  </svg>
);

const Chat_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g clipPath="url(#clip0_337_766)">
      <mask
        id="mask0_337_766"
        style={{ maskType: "luminance" }}
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="20"
        height="20"
      >
        <path d="M20 0H0V20H20V0Z" fill="white" />
      </mask>
      <g mask="url(#mask0_337_766)">
        <path
          d="M14.1665 1.66699H5.83317C3.53317 1.66699 1.6665 3.52533 1.6665 5.81699V10.8003V11.6337C1.6665 13.9253 3.53317 15.7837 5.83317 15.7837H7.08317C7.30817 15.7837 7.60817 15.9337 7.74984 16.117L8.99984 17.7753C9.54984 18.5087 10.4498 18.5087 10.9998 17.7753L12.2498 16.117C12.4082 15.9087 12.6582 15.7837 12.9165 15.7837H14.1665C16.4665 15.7837 18.3332 13.9253 18.3332 11.6337V5.81699C18.3332 3.52533 16.4665 1.66699 14.1665 1.66699ZM6.6665 10.0003C6.19984 10.0003 5.83317 9.62533 5.83317 9.16699C5.83317 8.70866 6.20817 8.33366 6.6665 8.33366C7.12484 8.33366 7.49984 8.70866 7.49984 9.16699C7.49984 9.62533 7.13317 10.0003 6.6665 10.0003ZM9.99984 10.0003C9.53317 10.0003 9.1665 9.62533 9.1665 9.16699C9.1665 8.70866 9.5415 8.33366 9.99984 8.33366C10.4582 8.33366 10.8332 8.70866 10.8332 9.16699C10.8332 9.62533 10.4665 10.0003 9.99984 10.0003ZM13.3332 10.0003C12.8665 10.0003 12.4998 9.62533 12.4998 9.16699C12.4998 8.70866 12.8748 8.33366 13.3332 8.33366C13.7915 8.33366 14.1665 8.70866 14.1665 9.16699C14.1665 9.62533 13.7998 10.0003 13.3332 10.0003Z"
          fill="#D4D8DF"
        />
      </g>
    </g>
    <defs>
      <clipPath id="clip0_337_766">
        <rect width="20" height="20" fill="white" />
      </clipPath>
    </defs>
  </svg>
);

type Message = {
  id: number;
  author: string;
  text: string;
  time: string;
};

export default function MeetingRoom() {
  /* ===============================
      --- ROUTER STATE ---
   =============================== */
  const location = useLocation();
  const { userName, micOn, camOn } = location.state || {};

  /* ===============================
      --- STATE ---
   =============================== */

  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState("");

  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [isHandRaised, setIsHandRaised] = useState(false);
  const [isCaptionsOpen, setIsCaptionsOpen] = useState(false);

  const [isMicOn, setIsMicOn] = useState(micOn !== undefined ? micOn : true);
  const [isCamOn, setIsCamOn] = useState(camOn !== undefined ? camOn : true);
  const [displayName] = useState(userName || "You"); // Store the name

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" && window.innerWidth <= 900,
  );

  const isDimmed = isMobile && (isChatOpen || isParticipantsOpen);

  const [seconds, setSeconds] = useState(0);

  /* ===============================
      --- REFS (DOM MIRRORING) ---
   =============================== */

  // Menu
  const moreOptionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreOptionsWrapperRef = useRef<HTMLDivElement | null>(null);

  // Media
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const camPlaceholderRef = useRef<HTMLDivElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const captionsPanelRef = useRef<HTMLDivElement | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);

  const wasSmallScreenRef = useRef(isMobile);

  /* ===============================
      --- TIMER (initTimer) ---
   =============================== */

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  /* ===============================
      --- MENU LOGIC (toggleMenu) ---
   =============================== */

  const toggleMenu = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsMenuOpen((v) => !v);
  };

  const closeMenu = () => setIsMenuOpen(false);

  /* ===============================
      --- MEDIA INIT (initMeetingMedia) ---
   =============================== */

  useEffect(() => {
    let mounted = true;

    async function initMeetingMedia() {
      if (!localVideoRef.current || !camPlaceholderRef.current) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (!mounted) return;

        stream
          .getAudioTracks()
          .forEach((t) => (t.enabled = micOn !== undefined ? micOn : true));
        stream
          .getVideoTracks()
          .forEach((t) => (t.enabled = camOn !== undefined ? camOn : true));

        localStreamRef.current = stream;
        localVideoRef.current.srcObject = stream;
      } catch (error) {
        console.error("Media Error:", error);
      }
    }

    initMeetingMedia();

    return () => {
      mounted = false;
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [micOn, camOn]);

  function toggleMic() {
    setIsMicOn((prev: boolean) => {
      const next = !prev;

      localStreamRef.current
        ?.getAudioTracks()
        .forEach((t) => (t.enabled = next));

      return next;
    });
  }

  function toggleCam() {
    setIsCamOn((prev: boolean) => {
      const next = !prev;

      localStreamRef.current
        ?.getVideoTracks()
        .forEach((t) => (t.enabled = next));

      return next;
    });
  }

  function sendMessage() {
    const text = chatInput.trim();
    if (!text) return;

    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        author: "You",
        text,
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ]);

    setChatInput("");
  }

  useEffect(() => {
    if (!isMenuOpen) return;

    const onClick = (e: MouseEvent) => {
      if (
        moreOptionsWrapperRef.current &&
        !moreOptionsWrapperRef.current.contains(e.target as Node)
      ) {
        closeMenu();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [isMenuOpen]);

  // function scrollToBottom(el: HTMLElement | null) {
  //   if (!el) return;
  //   setTimeout(() => {
  //     el.scrollTop = el.scrollHeight;
  //   }, 100);
  // }

  useEffect(() => {
    const el = messagesListRef.current;
    if (!isChatOpen || !el) return;

    el.scrollTop = el.scrollHeight;
  }, [messages, isChatOpen]);

  function toggleChat() {
    setIsChatOpen((v) => !v);
    setIsParticipantsOpen(false);
  }

  function toggleParticipants() {
    setIsParticipantsOpen((v) => !v);
    setIsChatOpen(false);
  }

  const closeParticipants = useCallback(() => {
    // sidebar.classList.remove("open");
    setIsParticipantsOpen(false);
  }, []);

  const closeChat = useCallback(() => {
    // sidebar.classList.remove("open");
    setIsChatOpen(false);
  }, []);

  useEffect(() => {
    let resizeTimer: number | undefined;

    const onResize = () => {
      const nextIsMobile = window.innerWidth <= 900;
      const wasSmallScreen = wasSmallScreenRef.current;

      setIsMobile(nextIsMobile);

      const chatOpen = isChatOpen;
      const partOpen = isParticipantsOpen;

      if (nextIsMobile && chatOpen && partOpen) {
        closeParticipants();
      }

      document.body.classList.add("resize-animation-stopper");
      clearTimeout(resizeTimer);

      resizeTimer = window.setTimeout(() => {
        document.body.classList.remove("resize-animation-stopper");
      }, 400);

      if (nextIsMobile && !wasSmallScreen && (chatOpen || partOpen)) {
        closeParticipants();
        closeChat();
      }

      // ✅ update previous value
      wasSmallScreenRef.current = nextIsMobile;
    };

    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isChatOpen, isParticipantsOpen, closeChat, closeParticipants]);

  useEffect(() => {
    let tooltipTimeout: number | undefined;
    const tooltipElements =
      document.querySelectorAll<HTMLElement>("[data-tooltip]");
    const cleanups: (() => void)[] = [];

    tooltipElements.forEach((el) => {
      const onEnter = () => {
        clearTimeout(tooltipTimeout);
        if (!document.body.classList.contains("tooltips-warm")) {
          tooltipTimeout = window.setTimeout(() => {
            document.body.classList.add("tooltips-warm");
          }, 500);
        }
      };

      const onLeave = () => {
        clearTimeout(tooltipTimeout);
        tooltipTimeout = window.setTimeout(() => {
          document.body.classList.remove("tooltips-warm");
        }, 500);
      };

      const onDown = () => {
        document.body.classList.remove("tooltips-warm");
      };

      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("mouseleave", onLeave);
      el.addEventListener("mousedown", onDown);

      cleanups.push(() => {
        el.removeEventListener("mouseenter", onEnter);
        el.removeEventListener("mouseleave", onLeave);
        el.removeEventListener("mousedown", onDown);
      });
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, []);

  // Fix: Scroll captions to bottom when opened
  useEffect(() => {
    if (isCaptionsOpen && captionsPanelRef.current) {
      // Small timeout ensures the CSS transition has started/finished layout
      setTimeout(() => {
        if (captionsPanelRef.current) {
          captionsPanelRef.current.scrollTop =
            captionsPanelRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [isCaptionsOpen]);

  /* ===============================
     RETURN
  =============================== */
  return (
    <div className={styles["app-container"]}>
      <div className={styles["main-content"]}>
        <div
          className={`${styles["right-content"]} ${isDimmed ? styles.dimmed : ""}`}
        >
          <div className={styles["video-section"]}>
            {/* Local Video */}
            <video
              id="local-video"
              // Correct version after CSS Modules
              className={`${styles["video-feed"]} ${isCamOn ? "" : styles.hidden}`}
              autoPlay
              playsInline
              muted
              ref={localVideoRef}
            />

            {/* Camera Placeholder */}
            <div
              className={`${styles["camera-placeholder"]} ${isCamOn ? styles.hidden : ""}`}
              id="camera-placeholder"
              ref={camPlaceholderRef}
            >
              <div className={styles["avatar-preview"]} id="placeholder-avatar">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <p>Your camera is off</p>
            </div>

            {/* Signing Badge */}
            <div className={styles["badge-signing"]}>
              <i className="fa-solid fa-hands-asl-interpreting"></i>
              <span>Signing Active</span>
            </div>

            {/* Hand Raised Badge */}
            <div
              className={`${styles["badge-hand-raised"]} ${isHandRaised ? styles.visible : ""}`}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M14.9998 9.16634V4.99967C14.9998 4.55765 14.8242 4.13372 14.5117 3.82116C14.1991 3.5086 13.7752 3.33301 13.3332 3.33301C12.8911 3.33301 12.4672 3.5086 12.1547 3.82116C11.8421 4.13372 11.6665 4.55765 11.6665 4.99967"
                  stroke="#FAFBFC"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M11.6668 8.33366V3.33366C11.6668 2.89163 11.4912 2.46771 11.1787 2.15515C10.8661 1.84259 10.4422 1.66699 10.0002 1.66699C9.55814 1.66699 9.13421 1.84259 8.82165 2.15515C8.50909 2.46771 8.3335 2.89163 8.3335 3.33366V5.00033"
                  stroke="#FAFBFC"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8.33333 8.74967V4.99967C8.33333 4.55765 8.15774 4.13372 7.84518 3.82116C7.53262 3.5086 7.10869 3.33301 6.66667 3.33301C6.22464 3.33301 5.80072 3.5086 5.48816 3.82116C5.17559 4.13372 5 4.55765 5 4.99967V11.6663"
                  stroke="#FAFBFC"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14.9999 6.66667C14.9999 6.22464 15.1755 5.80072 15.4881 5.48816C15.8006 5.17559 16.2246 5 16.6666 5C17.1086 5 17.5325 5.17559 17.8451 5.48816C18.1577 5.80072 18.3333 6.22464 18.3333 6.66667V11.6667C18.3333 13.4348 17.6309 15.1305 16.3806 16.3807C15.1304 17.631 13.4347 18.3333 11.6666 18.3333H9.99992C7.66659 18.3333 6.24992 17.6167 5.00826 16.3833L2.00826 13.3833C1.72154 13.0658 1.56791 12.6501 1.57919 12.2225C1.59047 11.7948 1.7658 11.3878 2.06886 11.0858C2.37192 10.7838 2.77951 10.6099 3.20723 10.6002C3.63496 10.5904 4.05006 10.7455 4.36659 11.0333L5.83326 12.5"
                  stroke="#FAFBFC"
                  strokeWidth="1.33333"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span id="handRaisedText">{displayName}</span>
            </div>

            {/* Participant Label */}
            <div className={styles["participant-label"]}>
              <span id="localParticipantName">{displayName}</span>
              <div className={styles["mic-icon"]} id="mic-icon">
                {/* SVG unchanged */}
                {isMicOn ? MIC_ON_SVG : MIC_OFF_SVG}{" "}
              </div>
            </div>
          </div>
          {/* Captions Section */}
          <div
            className={`${styles["captions-section"]} ${isCaptionsOpen && styles.active}`}
            id="captionsPanel"
            ref={captionsPanelRef}
          >
            {/* static messages kept exactly */}
            <div className={`${styles["message-row"]} ${styles.remote}`.trim()}>
              <div className={styles["avatar"]}>A</div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>Ahmed Omar</span>
                <div className={styles["message-text"]}>
                  shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
                </div>
              </div>
            </div>

            <div className={`${styles["message-row"]} ${styles.remote}`}>
              <div className={styles["avatar"]}>A</div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>Ahmed Omar</span>
                <div className={styles["message-text"]}>
                  shdbvk lsndkgn sdfbjbk sdb sdkjb sdjkb njdsgkb
                </div>
              </div>
            </div>
            <div className={`${styles["message-row"]} ${styles.local}`}>
              <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
                {displayName.charAt(0).toUpperCase()}{" "}
              </div>

              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>You</span>
                <div className={styles["message-text"]}>
                  sdljbf sd nsdklng sdg nskdlgn ksdlg sdkl ngsdl ngds
                </div>
              </div>
            </div>

            {/* <!-- NEW Message 4 --> */}
            <div className={`${styles["message-row"]} ${styles.remote}`}>
              <div className={styles["avatar"]}>S</div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>Sarah Doe</span>
                <div className={styles["message-text"]}>
                  Agreed, let's move forward with that plan.
                </div>
              </div>
            </div>

            {/* <!-- NEW Message 5 --> */}
            <div className={`${styles["message-row"]} ${styles.local}`}>
              <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
                {displayName.charAt(0).toUpperCase()}{" "}
              </div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>You</span>
                <div className={styles["message-text"]}>
                  Okay, I will update the timeline accordingly.
                </div>
              </div>
            </div>

            {/* <!-- NEW Message 6 --> */}
            <div className={`${styles["message-row"]} ${styles.remote}`}>
              <div className={styles["avatar"]}>S</div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>Sarah Doe</span>
                <div className={styles["message-text"]}>
                  Agreed, let's move forward with that plan.
                </div>
              </div>
            </div>

            {/* <!-- NEW Message 7 --> */}
            <div className={`${styles["message-row"]} ${styles.local}`}>
              <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
                {displayName.charAt(0).toUpperCase()}
              </div>
              <div className={styles["message-content"]}>
                <span className={styles["sender-name"]}>You</span>
                <div className={styles["message-text"]}>
                  Okay, I will update the timeline accordingly.
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside
          className={`${styles.sidebar} ${isParticipantsOpen && styles.open}`}
        >
          <div className={styles["sidebar-header"]}>
            <h2>Participants (4)</h2>

            <button
              className={styles["btn-close-sidebar"]}
              onClick={closeParticipants}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M5 5L15 15"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          <div className={styles["participants-list"]}>
            {/* Participant 1 */}
            <div className={styles["participant-container"]}>
              <div className={styles["participant-item"]}>
                <div className={styles["avatar"]}>A</div>
                <div className={styles["p-info"]}>
                  <span className={styles["p-name"]}>Ahmed Badr (Host)</span>
                  <span className={styles["p-status"]}>Meeting Host</span>
                </div>
              </div>
              <div className={styles["p-icons"]}>
                <i className="fa-solid fa-microphone"></i>
                <i className="fa-solid fa-video"></i>
              </div>
            </div>

            {/* Participant 2 */}
            <div className={styles["participant-container"]}>
              <div className={styles["participant-item"]}>
                <div
                  className={styles["avatar"]}
                  style={{ backgroundColor: "#eab308" }}
                >
                  S
                </div>
                <div className={styles["p-info"]}>
                  <span className={styles["p-name"]}>Sarah Doe</span>
                </div>
              </div>
              <div className={styles["p-icons"]}>
                <i className="fa-solid fa-microphone-slash text-red"></i>
                <i className="fa-solid fa-video"></i>
              </div>
            </div>

            {/* Participant 3 */}
            <div className={styles["participant-container"]}>
              <div className={styles["participant-item"]}>
                <div className={styles["avatar"]}>A</div>
                <div className={styles["p-info"]}>
                  <span className={styles["p-name"]}>Ahmed Omar</span>
                </div>
              </div>
              <div className={styles["p-icons"]}>
                <i className="fa-solid fa-microphone"></i>
                <i className="fa-solid fa-video-slash text-red"></i>
              </div>
            </div>

            {/* Participant 4 (You) */}
            <div className={styles["participant-container"]}>
              <div className={styles["participant-item"]}>
                <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
                  {displayName.charAt(0).toUpperCase()}{" "}
                </div>
                <div className={styles["p-info"]}>
                  <span className={styles["p-name"]}>{displayName} (YOU)</span>
                </div>
              </div>
              <div className={styles["p-icons"]}>
                <i
                  className={`fa-solid ${isMicOn ? "fa-microphone" : "fa-microphone-slash text-red"}`}
                ></i>
                <i
                  className={`fa-solid ${isCamOn ? "fa-video" : "fa-video-slash text-red"}`}
                ></i>
              </div>
            </div>
          </div>
        </aside>

        <aside className={`${styles.sidebar} ${isChatOpen && styles.open}`}>
          <div className={styles["sidebar-header"]}>
            <h2>In-call Messages</h2>
            <button className={styles["btn-close-sidebar"]} onClick={closeChat}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M5 5L15 15"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          <div className={styles["messages-list"]} ref={messagesListRef}>
            <div className={styles["message-group"]}>
              <div className={styles["msg-meta"]}>
                <span>Ahmed Omar</span>
                <span className={styles["time"]}>10:10 AM</span>
              </div>
              <div className={`${styles["msg-bubble"]} ${styles.incoming}`}>
                Lorem ipsum dolor sit amet consectetur.
              </div>
            </div>
            {messages.map((msg) => (
              <div key={msg.id} className={styles["message-group"]}>
                <div className={styles["msg-meta"]}>
                  <span>{msg.author}</span>
                  <span className={styles["time"]}>{msg.time}</span>
                </div>
                <div className={`${styles["msg-bubble"]} ${styles.outgoing}`}>
                  {msg.text}
                </div>
              </div>
            ))}
          </div>

          <div className={styles["input-area"]}>
            <div className={styles["input-wrapper"]}>
              <input
                type="text"
                placeholder="Type message here..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && chatInput.trim()) {
                    sendMessage();
                  }
                }}
              />

              <button
                className={styles["btn-send"]}
                onClick={sendMessage}
                disabled={!chatInput.trim()}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 22 22"
                  fill="currentColor"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M13.035 19.8279C11.9533 19.8279 10.4225 19.067 9.21247 15.4279L8.55247 13.4479L6.57247 12.7879C2.94247 11.5779 2.18164 10.047 2.18164 8.96537C2.18164 7.89287 2.94247 6.35287 6.57247 5.1337L14.355 2.53954C16.2983 1.8887 17.9208 2.0812 18.92 3.0712C19.9191 4.0612 20.1116 5.69287 19.4608 7.6362L16.8666 15.4187C15.6475 19.067 14.1166 19.8279 13.035 19.8279Z" />
                  <path d="M9.26773 13.1997C9.09356 13.1997 8.91939 13.1355 8.78189 12.998C8.51606 12.7322 8.51606 12.2922 8.78189 12.0263L12.0636 8.73551C12.3294 8.46967 12.7694 8.46967 13.0352 8.73551C13.3011 9.00134 13.3011 9.44134 13.0352 9.70717L9.75356 12.998C9.62523 13.1355 9.44189 13.1997 9.26773 13.1997Z" />
                </svg>
              </button>
            </div>
          </div>
        </aside>
      </div>
      <div className={styles["control-bar"]}>
        <div className={styles["meeting-info"]}>
          <span id="clock">{time}</span>
          <span className={styles["divider"]}>|</span> abc-defg-hij
        </div>

        <div className={styles["controls-center"]}>
          {/* MIC */}
          <button
            className={`${styles["btn-icon"]} ${
              isMicOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
            }`}
            data-tooltip={isMicOn ? "Mute" : "Unmute"}
            onClick={toggleMic}
          >
            {isMicOn ? MIC_ON_SVG : MIC_OFF_SVG}
          </button>

          {/* CAMERA */}
          <button
            className={`${styles["btn-icon"]} ${
              isCamOn ? `${styles.enabled} ${styles.clicked}` : styles.disabled
            }`}
            data-tooltip={isCamOn ? "Close Camera" : "Open Camera"}
            onClick={toggleCam}
          >
            {isCamOn ? CAM_ON_SVG : CAM_OFF_SVG}
          </button>

          {/* SHARE SCREEN */}
          <button
            className={`${styles["btn-icon"]} ${styles["share-screen"]} ${styles["desktop-only"]} ${
              isShareOpen && styles.clicked
            }`}
            data-tooltip="Share Screen" /* Add Tooltip if missing */
            onClick={() => setIsShareOpen((v) => !v)}
          >
            {Share_Screen_SVG}
          </button>

          {/* RAISE HAND */}
          <button
            className={`${styles["btn-icon"]} ${isHandRaised && styles.clicked}`}
            onClick={() => setIsHandRaised((v) => !v)}
            data-tooltip="Raise Hand"
          >
            {Raise_Hand_SVG}
          </button>

          {/* REACTIONS */}
          <button
            className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isReactionsOpen && styles.clicked}`}
            data-tooltip="Reactions"
            onClick={() => setIsReactionsOpen((v) => !v)}
          >
            {Reactions_SVG}
          </button>

          <div className={styles["separator"]} />
          {/* CAPTIONS */}
          <button
            className={`${styles["btn-icon"]} ${isCaptionsOpen && styles.clicked}`}
            onClick={() => setIsCaptionsOpen((v) => !v)}
            data-tooltip="Captions"
          >
            {CaptionsIcon}
          </button>

          {/* SETTINGS */}
          <button
            className={`${styles["btn-icon"]} ${styles["desktop-only"]} ${isSettingsOpen && styles.clicked}`}
            data-tooltip="Settings"
            onClick={() => setIsSettingsOpen((v) => !v)}
          >
            {SettingsIcon}
          </button>

          <div className={styles["separator"]} />

          <div
            className={styles["more-options-wrapper"]}
            ref={moreOptionsWrapperRef}
          >
            <button
              className={`${styles["btn-icon"]} ${styles["more-options"]}`}
              data-tooltip="More Options"
              aria-expanded={isMenuOpen}
              onClick={toggleMenu}
              ref={moreOptionsButtonRef}
            >
              {MoreOptionsIcon}
            </button>

            <div
              className={`${styles["more-menu-popup"]} ${!isMenuOpen && styles.hidden}`}
              id="moreMenu"
              ref={moreMenuRef}
              aria-hidden={!isMenuOpen}
            >
              <button
                className={`${styles["menu-item"]} ${styles["width-600"]}`}
                onClick={() => {
                  setIsShareOpen((v) => !v);
                  closeMenu();
                }}
              >
                {Share_Screen_SVG}
                <span>Share Screen</span>
              </button>

              <button
                className={`${styles["menu-item"]} ${styles["width-600"]}`}
                onClick={() => {
                  setIsReactionsOpen((v) => !v);
                  closeMenu();
                }}
              >
                {Reactions_SVG}
                <span>Reactions</span>
              </button>

              <div
                className={`${styles["hr-separator"]} ${styles["width-600"]}`}
              ></div>

              <button
                className={`${styles["menu-item"]} ${isParticipantsOpen && styles.clicked}`}
                onClick={() => {
                  toggleParticipants();
                  closeMenu();
                }}
              >
                {Participants_SVG}
                <span>Participants</span>
              </button>

              <button
                className={`${styles["menu-item"]} ${isChatOpen && styles.clicked}`}
                onClick={() => {
                  toggleChat();
                  closeMenu();
                }}
              >
                {Chat_SVG}
                <span>Chat</span>
              </button>

              <div
                className={`${styles["hr-separator"]} ${styles["width-600"]}`}
              ></div>

              <button
                className={`${styles["menu-item"]} ${styles["width-600"]}`}
                onClick={() => {
                  setIsSettingsOpen((v) => !v);
                  closeMenu();
                }}
              >
                {SettingsIcon}
                <span>Settings</span>
              </button>
            </div>
          </div>

          {/* Find the <a> tag at the bottom of controls-center and replace it with this: */}

          <Link
            to="/dashboard" /* or "/" */
            className={`${styles["btn-icon"]} ${styles["btn-end"]}`}
            data-tooltip="End Call"
          >
            {EndCallIcon}
          </Link>
        </div>
        <div className={styles["controls-right"]}>
          <button
            className={`${styles["btn-icon"]} ${isParticipantsOpen ? styles.clicked : ""}`}
            data-tooltip="Participants"
            onClick={() => toggleParticipants()}
          >
            {Participants_SVG}
          </button>

          <button
            className={`${styles["btn-icon"]} ${isChatOpen ? styles.clicked : ""}`}
            id="chatBtn"
            data-tooltip="Chat"
            onClick={() => toggleChat()}
          >
            {Chat_SVG}
          </button>
        </div>
      </div>
    </div>
  );
}
