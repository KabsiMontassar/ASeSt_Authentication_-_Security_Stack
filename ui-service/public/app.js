// SecureFlow UI - Main Application Script

// Utility functions
function showMessage(elementId, message, type = 'info') {
    const element = document.getElementById(elementId);
    if (!element) return;

    const box = document.createElement('div');
    box.className = `message ${type}`;
    box.textContent = message;
    element.replaceChildren(box);
}

function clearMessages(elementId) {
    const element = document.getElementById(elementId);
    if (element) {
        element.innerHTML = '';
    }
}

function redirectTo(path) {
    window.location.href = path;
}

// The server ends the session and clears the cookies
async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    redirectTo('/');
}

// Helper function to extract CSRF token from Kratos flow response
function extractCSRFToken(flowData) {
    if (!flowData || !flowData.ui || !flowData.ui.nodes) {
        return null;
    }
    
    const csrfNode = flowData.ui.nodes.find(node => 
        node.attributes && node.attributes.name === 'csrf_token'
    );
    
    return csrfNode ? csrfNode.attributes.value : null;
}

// Check authentication status
async function checkAuthStatus() {
    try {
        const response = await fetch('/api/session');
        if (response.ok) {
            const session = await response.json();
            return session;
        }
    } catch (error) {
        console.log('Not authenticated');
    }
    return null;
}

// Update navigation based on auth status
async function updateNavigation() {
    const nav = document.getElementById('nav');
    if (!nav) return;

    const session = await checkAuthStatus();

    if (session) {
        nav.innerHTML = `
            <span id="welcome"></span>
            <a href="/dashboard">Dashboard</a>
            <button id="logoutBtn">Logout</button>
        `;
        document.getElementById('welcome').textContent = session.identity.traits.email;
        document.getElementById('logoutBtn').addEventListener('click', logout);
    } else {
        nav.innerHTML = `
            <button id="loginBtn">Login</button>
            <button id="registerBtn">Register</button>
        `;

        // Add navigation handlers
        document.getElementById('loginBtn').addEventListener('click', () => redirectTo('/login'));
        document.getElementById('registerBtn').addEventListener('click', () => redirectTo('/registration'));
    }
}

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    updateNavigation();
});