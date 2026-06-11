import { google } from 'googleapis';
import http from 'http';
import readline from 'readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const question = (query) => new Promise((resolve) => rl.question(query, resolve));

async function main() {
  console.log('=== Google Drive OAuth 2.0 Refresh Token Generator ===\n');
  console.log('Before running this script:');
  console.log('1. Go to Google Cloud Console (https://console.cloud.google.com).');
  console.log('2. Ensure "Google Drive API" is enabled.');
  console.log('3. Go to "OAuth consent screen", choose External, and configure it.');
  console.log('   IMPORTANT: Under "Test users", add your own Google email!');
  console.log('4. Go to "Credentials" -> "Create Credentials" -> "OAuth client ID".');
  console.log('   Select Application Type: Web application');
  console.log('   Add Authorized Redirect URI: http://localhost:3000/oauth2callback\n');

  const clientId = await question('Enter your Google Client ID: ');
  const clientSecret = await question('Enter your Google Client Secret: ');

  if (!clientId || !clientSecret) {
    console.error('Error: Both Client ID and Client Secret are required.');
    process.exit(1);
  }

  const redirectUri = 'http://localhost:3000/oauth2callback';
  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/drive'],
    prompt: 'consent' // ensures we get a refresh token every time
  });

  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/oauth2callback')) {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const code = url.searchParams.get('code');

      if (!code) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Failed: No code returned in redirect.');
        console.error('Error: Authorization code not found in request URL.');
        process.exit(1);
      }

      try {
        const { tokens } = await oauth2Client.getToken(code);
        
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<h1>Authentication successful!</h1><p>You can close this tab and return to the terminal.</p>');

        console.log('\n=========================================');
        console.log('🎉 SUCCESSFULLY OBTAINED REFRESH TOKEN! 🎉');
        console.log('=========================================\n');
        console.log('Copy these variables into your .env file:\n');
        console.log(`GOOGLE_CLIENT_ID=${clientId}`);
        console.log(`GOOGLE_CLIENT_SECRET=${clientSecret}`);
        console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
        console.log('Note: Please make sure you remove or comment out GOOGLE_CREDENTIALS_PATH in your .env');
        console.log('so the bot knows to use these OAuth credentials instead.');

        server.close();
        process.exit(0);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`Error: ${err.message}`);
        console.error('Error exchanging code for tokens:', err);
        process.exit(1);
      }
    }
  });

  server.listen(3000, () => {
    console.log('\n1. Open the following URL in your browser:\n');
    console.log(authUrl);
    console.log('\n2. Grant access and you will be redirected.');
    console.log('Waiting for authentication on port 3000...');
  });
}

main().catch(console.error);
