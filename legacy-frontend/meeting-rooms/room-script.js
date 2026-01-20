// Simple Timer Logic for the Meeting
function initTimer() {
  let seconds = 0;
  const clockElement = document.getElementById("clock");

  function updateTimer() {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;

    // Format to MM:SS
    const formattedM = String(m).padStart(2, "0");
    const formattedS = String(s).padStart(2, "0");

    if (clockElement) {
      clockElement.textContent = `${formattedM}:${formattedS}`;
    }
    seconds++;
  }

  // Update immediately then every second
  updateTimer();
  setInterval(updateTimer, 1000);
}

function updateButtonStates(type, isActive) {
  let mainBtn, menuBtn;

  if (type === "chat") {
    mainBtn = document.getElementById("chatBtn");
    menuBtn = document.getElementById("btnChatMenu");
  } else if (type === "participants") {
    mainBtn = document.getElementById("btnParticipants");
    menuBtn = document.getElementById("btnParticipantsMenu");
  }

  // Toggle class for both (if they exist)
  if (mainBtn)
    isActive
      ? mainBtn.classList.add("clicked")
      : mainBtn.classList.remove("clicked");
  if (menuBtn)
    isActive
      ? menuBtn.classList.add("clicked")
      : menuBtn.classList.remove("clicked");
}

// Menu Toggle Logic
function toggleMenu() {
  const moreOptionsButton = document.getElementById("btnMore");
  const menu = document.getElementById("moreMenu");
  const wrapper = document.querySelector(".more-options-wrapper");

  if (!moreOptionsButton || !menu || !wrapper) return;

  // Toggle menu visibility
  function open() {
    menu.classList.remove("hidden");
    moreOptionsButton.setAttribute("aria-expanded", "true");
    menu.setAttribute("aria-hidden", "false");
  }

  function close() {
    menu.classList.add("hidden");
    moreOptionsButton.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-hidden", "true");
  }

  function toggle() {
    menu.classList.contains("hidden") ? open() : close();
  }

  // Button click handler
  moreOptionsButton.addEventListener("click", (e) => {
    e.stopPropagation();
    toggle();
  });

  // Close menu when clicking outside
  document.addEventListener("click", (e) => {
    if (!wrapper.contains(e.target) && !menu.classList.contains("hidden")) {
      close();
    }
  });

  // Close on Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.classList.contains("hidden")) {
      close();
    }
  });

  // Close after selecting a menu item
  menu.addEventListener("click", (e) => {
    const menuItem = e.target.closest(".menu-item");
    if (menuItem) {
      close();
    }
  });
}

function toggleBtn(btn) {
  const isClicked = btn.classList.contains("clicked");
  if (isClicked) {
    btn.classList.remove("clicked");
  } else {
    btn.classList.add("clicked");
  }
}

/* --- MEDIA VARIABLES --- */
let localStream = null;
let isAudioEnabled = false; // Start Muted
let isVideoEnabled = false; // Start Camera Off

// DOM Elements
// FIXED: This ID now matches the HTML
const localVideo = document.getElementById("local-video");
const camPlaceholder = document.getElementById("camera-placeholder");

/* --- 1. Initialize Media on Load --- */
/* --- 1. Initialize Media on Load --- */
async function initMeetingMedia() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });

    // Assign stream to video element
    localVideo.srcObject = localStream;

    // IMMEDIATELY disable tracks to match the initial variables (false)
    // This prevents the camera light from turning on briefly
    localStream
      .getAudioTracks()
      .forEach((track) => (track.enabled = isAudioEnabled));
    localStream
      .getVideoTracks()
      .forEach((track) => (track.enabled = isVideoEnabled));
  } catch (error) {
    console.error("Media Error:", error);
    // Optional: Update UI to show error state if permission denied
  }
}

function toggleMic(btn) {
  isAudioEnabled = !isAudioEnabled;

  // 1. Hardware Toggle
  if (localStream) {
    localStream
      .getAudioTracks()
      .forEach((track) => (track.enabled = isAudioEnabled));
  }

  // 2. UI Update
  const participantLabelIcon = document.getElementById("mic-icon");

  if (isAudioEnabled) {
    // State: ON (White Icon)
    btn.classList.remove("disabled");
    btn.classList.add("enabled");
    btn.setAttribute("data-tooltip", "Mute");

    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M10 15.833V18.333" stroke="#FAFBFC" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.8332 8.33301V9.99967C15.8332 11.5468 15.2186 13.0305 14.1246 14.1245C13.0307 15.2184 11.5469 15.833 9.99984 15.833C8.45274 15.833 6.96901 15.2184 5.87505 14.1245C4.78109 13.0305 4.1665 11.5468 4.1665 9.99967V8.33301" stroke="#FAFBFC" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M12.5 4.16699C12.5 2.78628 11.3807 1.66699 10 1.66699C8.61929 1.66699 7.5 2.78628 7.5 4.16699V10.0003C7.5 11.381 8.61929 12.5003 10 12.5003C11.3807 12.5003 12.5 11.381 12.5 10.0003V4.16699Z" stroke="#FAFBFC" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;

    // Small icon on video
    participantLabelIcon.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M10 15.833V18.333" stroke="#22C55E" stroke-width="1.33333" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.8332 8.33301V9.99967C15.8332 11.5468 15.2186 13.0305 14.1246 14.1245C13.0307 15.2184 11.5469 15.833 9.99984 15.833C8.45274 15.833 6.96901 15.2184 5.87505 14.1245C4.78109 13.0305 4.1665 11.5468 4.1665 9.99967V8.33301" stroke="#22C55E" stroke-width="1.33333" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M12.5 4.16699C12.5 2.78628 11.3807 1.66699 10 1.66699C8.61929 1.66699 7.5 2.78628 7.5 4.16699V10.0003C7.5 11.381 8.61929 12.5003 10 12.5003C11.3807 12.5003 12.5 11.381 12.5 10.0003V4.16699Z" stroke="#22C55E" stroke-width="1.33333" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  } else {
    // State: OFF (Red Slashed Icon)
    btn.classList.remove("enabled");
    btn.classList.add("disabled");
    btn.setAttribute("data-tooltip", "Unmute");

    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 19V22" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M14.9998 9.33999V4.99999C14.9958 4.32636 14.7651 3.6737 14.345 3.14711C13.9249 2.62053 13.3397 2.25066 12.6838 2.09708C12.0279 1.94349 11.3394 2.01514 10.7292 2.30046C10.119 2.58579 9.62253 3.06819 9.31982 3.66999" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16.95 16.95C15.971 17.9291 14.7237 18.5958 13.3658 18.866C12.0078 19.1361 10.6003 18.9975 9.32115 18.4676C8.042 17.9378 6.94872 17.0405 6.17955 15.8893C5.41039 14.738 4.9999 13.3845 5 12V10" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M18.8901 13.23C18.963 12.824 18.9998 12.4124 19.0001 12V10" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M2 2L22 22" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M9 9V12C9.00052 12.593 9.17675 13.1725 9.50643 13.6653C9.83611 14.1582 10.3045 14.5423 10.8523 14.7691C11.4002 14.996 12.0029 15.0554 12.5845 14.9399C13.1661 14.8243 13.7005 14.539 14.12 14.12" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;

    // Small icon on video
    participantLabelIcon.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M8.5 12.6665V14.6665" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10.6249 6.2265V3.33317C10.622 2.88408 10.4586 2.44897 10.1611 2.09791C9.86347 1.74685 9.44901 1.50028 8.98441 1.39789C8.51981 1.2955 8.03212 1.34326 7.59987 1.53348C7.16763 1.7237 6.81598 2.0453 6.60156 2.4465" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M12.0061 11.2998C11.3127 11.9526 10.4291 12.3971 9.46726 12.5772C8.50539 12.7572 7.50838 12.6648 6.60232 12.3116C5.69626 11.9584 4.92184 11.3602 4.37702 10.5927C3.8322 9.82518 3.54143 8.92287 3.5415 7.99984V6.6665" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M13.3804 8.81984C13.432 8.5492 13.458 8.2748 13.4583 7.99984V6.6665" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M1.4165 1.3335L15.5832 14.6668" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M6.375 6V8C6.37537 8.39531 6.5002 8.78164 6.73372 9.11022C6.96724 9.43879 7.29899 9.69487 7.68705 9.8461C8.07511 9.99733 8.50209 10.0369 8.91405 9.95991C9.32602 9.88288 9.70449 9.69268 10.0017 9.41333" stroke="#EF4444" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
}

function toggleCam(btn) {
  isVideoEnabled = !isVideoEnabled;

  // 1. Hardware Toggle
  if (localStream) {
    localStream
      .getVideoTracks()
      .forEach((track) => (track.enabled = isVideoEnabled));
  }

  // 2. UI Update (Show/Hide Placeholder)
  if (isVideoEnabled) {
    // State: ON (White Icon)
    btn.classList.remove("disabled");
    btn.classList.add("enabled");
    btn.setAttribute("data-tooltip", "Close Camera");

    // Hide Placeholder, Show Video
    camPlaceholder.classList.add("hidden");
    localVideo.classList.remove("hidden");

    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M13.3335 10.8334L17.686 13.7351C17.7487 13.7768 17.8216 13.8008 17.8969 13.8044C17.9722 13.808 18.0471 13.7911 18.1135 13.7555C18.1799 13.7199 18.2355 13.667 18.2742 13.6024C18.313 13.5377 18.3335 13.4638 18.3335 13.3884V6.55839C18.3335 6.48508 18.3142 6.41306 18.2775 6.3496C18.2408 6.28614 18.188 6.23349 18.1244 6.19697C18.0608 6.16045 17.9887 6.14136 17.9154 6.1416C17.8421 6.14185 17.7702 6.16144 17.7068 6.19839L13.3335 8.75006" stroke="#FAFBFC" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M11.6665 5H3.33317C2.4127 5 1.6665 5.74619 1.6665 6.66667V13.3333C1.6665 14.2538 2.4127 15 3.33317 15H11.6665C12.587 15 13.3332 14.2538 13.3332 13.3333V6.66667C13.3332 5.74619 12.587 5 11.6665 5Z" stroke="#FAFBFC" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  } else {
    // State: OFF (Red Slashed Icon)
    btn.classList.remove("enabled");
    btn.classList.add("disabled");
    btn.setAttribute("data-tooltip", "Open Camera");

    // Show Placeholder, Hide Video
    camPlaceholder.classList.remove("hidden");
    // We don't necessarily need to hide the video tag if tracks are off,
    // but adding a class ensures the placeholder sits on top perfectly.

    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M10.6602 6H14.0002C14.5306 6 15.0393 6.21071 15.4144 6.58579C15.7894 6.96086 16.0002 7.46957 16.0002 8V10.5L21.2482 7.438C21.3241 7.39366 21.4105 7.37015 21.4985 7.36985C21.5864 7.36956 21.6729 7.39248 21.7492 7.4363C21.8255 7.48012 21.8889 7.5433 21.9329 7.61945C21.977 7.6956 22.0002 7.78202 22.0002 7.87V16.066" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 16C16 16.5304 15.7893 17.0391 15.4142 17.4142C15.0391 17.7893 14.5304 18 14 18H4C3.46957 18 2.96086 17.7893 2.58579 17.4142C2.21071 17.0391 2 16.5304 2 16V8C2 7.46957 2.21071 6.96086 2.58579 6.58579C2.96086 6.21071 3.46957 6 4 6H6" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M2 2L22 22" stroke="#FAFBFC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
}

// Initialize: Check if we want captions open by default
document.addEventListener("DOMContentLoaded", () => {
  const captionsBtn = document.getElementById("btnCaptions");
  const captionsPanel = document.getElementById("captionsPanel");

  // If the button has class 'clicked' in HTML, open the panel immediately
  if (captionsBtn && captionsBtn.classList.contains("clicked")) {
    captionsPanel.classList.add("active");
  }
  initMeetingMedia();
});

function toggleRaiseHand(btn) {
  const badge = document.getElementById("handRaisedBadge");

  toggleBtn(btn);

  const isRaised = btn.classList.contains("clicked");

  if (isRaised) {
    badge.classList.add("visible");
  } else {
    badge.classList.remove("visible");
  }
}

const chatInput = document.getElementById("chatInput");
const messagesList = document.getElementById("messagesList");
const sendBtn = document.getElementById("sendBtn"); // Make sure you added id="sendBtn" to HTML

// 1. Listen for typing to enable/disable button
chatInput.addEventListener("input", function () {
  const text = chatInput.value.trim();

  if (text.length > 0) {
    sendBtn.disabled = false; // Enable if there is text
  } else {
    sendBtn.disabled = true; // Disable if empty
  }
});

// 2. Updated Send Function
function sendMessage() {
  const text = chatInput.value.trim();

  if (text !== "") {
    // ... (Your existing code to create message HTML) ...
    const messageGroup = document.createElement("div");
    messageGroup.className = "message-group";
    const now = new Date();
    const timeString = now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    // Note: Using the updated structure from previous steps
    messageGroup.innerHTML = `
            <div class="msg-meta">
                <span>You</span>
                <span class="time">${timeString}</span>
            </div>
            <div class="msg-bubble outgoing">
                ${text}
            </div>
        `;

    messagesList.appendChild(messageGroup);

    // Clear input
    chatInput.value = "";

    // IMPORTANT: Disable button again after sending
    sendBtn.disabled = true;

    // Scroll to bottom
    messagesList.scrollTop = messagesList.scrollHeight;
  }
}

// Allow sending with "Enter" key
chatInput.addEventListener("keypress", function (e) {
  if (e.key === "Enter") {
    // Only send if the button is not disabled
    if (!sendBtn.disabled) {
      sendMessage();
    }
  }
});

function scrollToBottom(element) {
  if (element) {
    // We use a small timeout to ensure the browser has applied the 'active' class
    // and calculated dimensions before we scroll.
    setTimeout(() => {
      element.scrollTop = element.scrollHeight;
    }, 100);
  }
}

function toggleCaptions(btn) {
  const panel = document.getElementById("captionsPanel");

  // 1. Toggle Button Visuals
  toggleBtn(btn);

  // 2. Logic: Open/Close Panel
  const isNowActive = btn.classList.contains("clicked");

  if (isNowActive) {
    panel.classList.add("active");
    // NEW: Scroll to bottom immediately when opening
    scrollToBottom(panel);
  } else {
    panel.classList.remove("active");
  }
}

// Helper to detect if we should enforce "One Panel at a time"
function isSmallScreen() {
  return window.innerWidth < 768; // Match the CSS media query
}

function toggleChat(btn) {
  const sidebar = document.getElementById("chatSidebar");
  const messagesList = document.getElementById("messagesList");

  // 1. One Panel Rule: Close Participants if open
  if (!sidebar.classList.contains("open")) {
    closeParticipants();
  }

  // 2. Toggle Logic
  if (sidebar.classList.contains("open")) {
    closeChat(); // Use the central close function
  } else {
    sidebar.classList.add("open");
    updateButtonStates("chat", true); // Turn BOTH buttons Purple

    // Auto-scroll and Mobile Dimming
    scrollToBottom(messagesList);
    handleMobileDimming(true);
  }
}

function closeChat() {
  const sidebar = document.getElementById("chatSidebar");
  sidebar.classList.remove("open");

  updateButtonStates("chat", false); // Turn BOTH buttons Gray/Transparent
  handleMobileDimming(false);
}

function toggleParticipants(btn) {
  const sidebar = document.getElementById("participantsSidebar");

  // 1. One Panel Rule: Close Chat if open
  if (!sidebar.classList.contains("open")) {
    closeChat();
  }

  // 2. Toggle Logic
  if (sidebar.classList.contains("open")) {
    closeParticipants();
  } else {
    sidebar.classList.add("open");
    updateButtonStates("participants", true); // Turn BOTH buttons Purple
    handleMobileDimming(true);
  }
}

function closeParticipants() {
  const sidebar = document.getElementById("participantsSidebar");
  sidebar.classList.remove("open");

  updateButtonStates("participants", false); // Turn BOTH buttons Gray/Transparent
  handleMobileDimming(false);
}

// Helper for mobile backdrop
function handleMobileDimming(isOpen) {
  const stage = document.querySelector(".stage-section");
  const isMobile = window.innerWidth <= 900;

  // Only apply dimming if on mobile
  if (isMobile && stage) {
    // Check if ANY sidebar is still open (in case we switched directly)
    const chatOpen = document
      .getElementById("chatSidebar")
      .classList.contains("open");
    const partOpen = document
      .getElementById("participantsSidebar")
      .classList.contains("open");

    if (chatOpen || partOpen) {
      stage.classList.add("dimmed");
    } else {
      stage.classList.remove("dimmed");
    }
  }
}

window.addEventListener("resize", () => {
  // If we cross the boundary to small screen, enforce single panel
  if (isSmallScreen()) {
    const chatOpen = document
      .getElementById("chatSidebar")
      .classList.contains("open");
    const partOpen = document
      .getElementById("participantsSidebar")
      .classList.contains("open");

    // If both are open, close one (e.g., participants)
    if (chatOpen && partOpen) {
      closeParticipants();
    }
  }
});

/* --- Smart Tooltip Logic (Warm State Manager) --- */
let tooltipTimeout;

function initSmartTooltips() {
  const tooltipElements = document.querySelectorAll("[data-tooltip]");

  tooltipElements.forEach((el) => {
    el.addEventListener("mouseenter", () => {
      // 1. If we hover, clear any cooldown timer
      clearTimeout(tooltipTimeout);

      // 2. We are effectively "hovering", so after the CSS delay (500ms),
      // the user will see the tooltip.
      // If they leave and enter another one quickly, we want it instant.
      // So we set the body to "warm" after a short moment.

      if (!document.body.classList.contains("tooltips-warm")) {
        // Wait for the first tooltip to show (sync with CSS delay)
        tooltipTimeout = setTimeout(() => {
          document.body.classList.add("tooltips-warm");
        }, 500);
      }
    });

    el.addEventListener("mouseleave", () => {
      // 3. When leaving, start a cooldown.
      // If no other button is hovered within 500ms, go cold.
      clearTimeout(tooltipTimeout);

      tooltipTimeout = setTimeout(() => {
        document.body.classList.remove("tooltips-warm");
      }, 500);
    });

    // 4. Hide immediately on click
    el.addEventListener("mousedown", () => {
      document.body.classList.remove("tooltips-warm");
      // Force hide by blurring (optional, depends on UX preference)
      // el.blur();
    });
  });
}

// Ensure you call this in your init
document.addEventListener("DOMContentLoaded", () => {
  initTimer();
  toggleMenu();
  initSmartTooltips();
});

/* --- Prevent Layout Transitions During Resize & Handle Priority --- */
let resizeTimer;
let wasSmallScreen = isSmallScreen(); // Track previous state

window.addEventListener("resize", () => {
  // 1. Add the class to body to stop all transitions
  document.body.classList.add("resize-animation-stopper");

  // 2. Clear previous timer
  clearTimeout(resizeTimer);

  // 3. Set a timer to remove the class 400ms after resizing STOPS
  resizeTimer = setTimeout(() => {
    document.body.classList.remove("resize-animation-stopper");
  }, 400);

  const currentlySmall = isSmallScreen();

  // LOGIC: If we are resizing AND we are now on a small screen...
  if (currentlySmall) {
    const chatOpen = document
      .getElementById("chatSidebar")
      .classList.contains("open");
    const partOpen = document
      .getElementById("participantsSidebar")
      .classList.contains("open");

    if (!wasSmallScreen && (chatOpen || partOpen)) {
      // We just shrank the window. Close sidebars to show Video.
      closeParticipants();
      closeChat();
    }
  }

  // Update state for next resize event
  wasSmallScreen = currentlySmall;
});
