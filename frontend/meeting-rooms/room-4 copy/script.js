// Simple Timer Logic for the Meeting
function initTimer() {
    let seconds = 0;
    const clockElement = document.getElementById('clock');

    function updateTimer() {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        
        // Format to MM:SS
        const formattedM = String(m).padStart(2, '0');
        const formattedS = String(s).padStart(2, '0');
        
        if(clockElement) {
            clockElement.textContent = `${formattedM}:${formattedS}`;
        }
        seconds++;
    }

    // Update immediately then every second
    updateTimer();
    setInterval(updateTimer, 1000);
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    initTimer();
});