const fs = require('fs');
const env = fs.readFileSync('.env', 'utf8');
const YOUTUBE_API_KEY = env.split('\n').find(line => line.startsWith('YOUTUBE_API_KEY=')).split('=')[1].trim();

async function test() {
  const vid = 'kJQP7kiw5Fk'; // Despacito
  console.log('Testing relatedToVideoId...');
  try {
    const res1 = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&relatedToVideoId=${vid}&type=video&maxResults=5&key=${YOUTUBE_API_KEY}`);
    const data1 = await res1.json();
    console.log('RelatedToVideoId items:', data1.items ? data1.items.length : JSON.stringify(data1.error));
  } catch (err) {
    console.error(err);
  }
  
  console.log('Testing RD Playlist...');
  try {
    const res2 = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=RD${vid}&maxResults=5&key=${YOUTUBE_API_KEY}`);
    const data2 = await res2.json();
    console.log('RD Playlist items:', data2.items ? data2.items.length : JSON.stringify(data2.error));
  } catch(err) {
    console.error(err);
  }
}
test();
