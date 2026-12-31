const { hashPassword } = require('../src/auth');

const input = process.argv[2];
if (!input || input.length < 8) {
  console.error('Usage: npm run hash-password -- "<your-strong-password-min-8-chars>"');
  process.exit(1);
}

const hash = hashPassword(input);
console.log('Add this encrypted/hashed value to your .env file or Render Environment Variables:');
console.log(`ADMIN_PASSWORD_HASH=${hash}`);
