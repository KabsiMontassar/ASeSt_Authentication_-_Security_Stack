// Dashboard Page Script

const line = (label, value) => {
    const p = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = `${label} `;
    p.append(strong, value);
    return p;
};

document.addEventListener('DOMContentLoaded', async () => {
    const session = await checkAuthStatus();
    if (!session) return redirectTo('/login');

    const { id, traits, created_at } = session.identity;
    document.getElementById('userInfo').textContent = traits.email;
    document.getElementById('userProfile').replaceChildren(
        line('Email:', traits.email),
        line('User ID:', id),
        line('Created:', new Date(created_at).toLocaleDateString('en-GB')),
        line('Last sign-in:', new Date(session.authenticated_at).toLocaleString('en-GB'))
    );
    document.getElementById('logoutBtn').addEventListener('click', logout);
    document.getElementById('refreshApiBtn').addEventListener('click', loadAccess);
    loadAccess();
});

// What the service answered through the gateway, for this person's token
async function loadAccess() {
    const response = await fetch('/api/access');
    if (response.status === 401) return redirectTo('/oauth/start');
    const list = document.getElementById('access');
    if (!response.ok) return list.replaceChildren(line('Error:', 'the gateway did not answer'));

    const results = await response.json();
    list.replaceChildren(...results.map(({ url, status }) => {
        const row = line(`GET ${url}`, `${status} ${status === 200 ? 'allowed' : status === 403 ? 'refused' : 'error'}`);
        row.className = `access ${status === 200 ? 'yes' : 'no'}`;
        return row;
    }));
    const user = results[0];
    document.getElementById('role').replaceChildren(line('Role:', user.status === 200 ? user.data.roles.join(', ') : 'unknown'));
}
