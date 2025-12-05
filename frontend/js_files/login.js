function validate() {
    let Email = document.getElementById("email").value;
    let password = document.getElementById("password").value;
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(Email)) {
        alert("Please enter a valid email address");
        return false;
    }
    const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/;
    if (!passwordPattern.test(password)) {
        alert("Password must include uppercase, lowercase, a number, and a special character.");
        return false;
    }
    window.location.href = "home.html";
    return false;
}

function togglePassword() {
    let password = document.getElementById("password");
    if (password.type === "password") {
        password.type = "text";
    } else {
        password.type = "password";
    }
}


