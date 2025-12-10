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

// Menu Toggle Logic
function toggleMenu() {
    const moreOptionsButton = document.getElementById('btnMore');
    const menu = document.getElementById('moreMenu');
    const wrapper = document.querySelector('.more-options-wrapper');

    if (!moreOptionsButton || !menu || !wrapper) return;

    // Toggle menu visibility
    function open() {
        menu.classList.remove('hidden');
        moreOptionsButton.setAttribute('aria-expanded', 'true');
        menu.setAttribute('aria-hidden', 'false');
    }

    function close() {
        menu.classList.add('hidden');
        moreOptionsButton.setAttribute('aria-expanded', 'false');
        menu.setAttribute('aria-hidden', 'true');
    }

    function toggle() {
        menu.classList.contains('hidden') ? open() : close();
    }

    // Button click handler
    moreOptionsButton.addEventListener('click', (e) => {
        e.stopPropagation();
        toggle();
    });

    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
        if (!wrapper.contains(e.target) && !menu.classList.contains('hidden')) {
            close();
        }
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !menu.classList.contains('hidden')) {
            close();
        }
    });

    // Close after selecting a menu item
    menu.addEventListener('click', (e) => {
        const menuItem = e.target.closest('.menu-item');
        if (menuItem) {
            close();
        }
    });
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    initTimer();
    toggleMenu();
});