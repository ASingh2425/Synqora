import type { VercelRequest, VercelResponse } from '@vercel/node';

/** Deletes the user's authorization of this OAuth app, which invalidates all of its tokens for them. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    const token = req.body?.access_token;
    if (typeof token !== 'string' || !token) {
        return res.status(400).json({ error: 'access_token is required' });
    }

    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        return res.status(500).json({ error: 'OAuth Server Configuration Error' });
    }

    try {
        const response = await fetch(`https://api.github.com/applications/${clientId}/grant`, {
            method: 'DELETE',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
                'Content-Type': 'application/json',
                'User-Agent': 'Synqora'
            },
            body: JSON.stringify({ access_token: token })
        });

        if (response.status === 204) {
            return res.status(200).json({ revoked: true });
        }
        console.error('GitHub refused to revoke the grant:', response.status);
        return res.status(502).json({ error: 'GitHub did not confirm the revocation' });
    } catch (error) {
        console.error('Revoke error:', error);
        return res.status(502).json({ error: 'Could not reach GitHub' });
    }
}
