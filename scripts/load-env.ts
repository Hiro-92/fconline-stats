import { config } from "dotenv";

// Next.js 밖에서 실행되는 스크립트도 같은 .env.local을 쓴다.
config({ path: ".env.local", quiet: true });
