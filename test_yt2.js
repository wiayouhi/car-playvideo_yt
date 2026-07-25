const fs = require('fs');
const env = fs.readFileSync('.env', 'utf8');
const YOUTUBE_API_KEY = env.split('\n').find(line => line.startsWith('YOUTUBE_API_KEY=')).split('=')[1].trim();
async function test() {
  const vid = 'kJQP7kiw5Fk';
  const res = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=RD${vid}&maxResults=5&key=${YOUTUBE_API_KEY}`);
  const data = await res.json();
  console.log(JSON.stringify(data.items, null, 2));
}
test();
