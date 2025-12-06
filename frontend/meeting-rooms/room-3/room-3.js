// Initialize Icons
lucide.createIcons();

// Select DOM elements
const chatInput = document.getElementById('chatInput');
const messagesList = document.getElementById('messagesList');
const sendBtn = document.getElementById('sendBtn'); // Make sure you added id="sendBtn" to HTML

// 1. Listen for typing to enable/disable button
chatInput.addEventListener('input', function() {
    const text = chatInput.value.trim();
    
    if (text.length > 0) {
        sendBtn.disabled = false; // Enable if there is text
    } else {
        sendBtn.disabled = true;  // Disable if empty
    }
});

// 2. Updated Send Function
function sendMessage() {
    const text = chatInput.value.trim();
    
    if (text !== "") {
        // ... (Your existing code to create message HTML) ...
        const messageGroup = document.createElement('div');
        messageGroup.className = 'message-group';
        const now = new Date();
        const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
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
        chatInput.value = '';

        // IMPORTANT: Disable button again after sending
        sendBtn.disabled = true; 

        // Scroll to bottom
        messagesList.scrollTop = messagesList.scrollHeight;
    }
}

// Allow sending with "Enter" key
chatInput.addEventListener('keypress', function (e) {
    if (e.key === 'Enter') {
        // Only send if the button is not disabled
        if (!sendBtn.disabled) {
            sendMessage();
        }
    }
});

// Function to update the clock
function updateClock() {
    const now = new Date();
    // Get hours and minutes
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    
    // Update the HTML element
    const clockElement = document.getElementById('clock');
    if (clockElement) {
        clockElement.innerText = `${hours}:${minutes}`;
    }
}

// Run immediately, then update every second
updateClock();
setInterval(updateClock, 1000);