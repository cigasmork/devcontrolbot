// deploy-commands.js
// 이 파일은 dev control bot의 slash command를 길드에 배포하는 스크립트입니다.

import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder } from 'discord.js';

const { DISCORD_TOKEN, APP_ID, GUILD_ID } = process.env;

if (!DISCORD_TOKEN || !APP_ID || !GUILD_ID) {
  console.error('❌ Please set DISCORD_TOKEN, APP_ID, and GUILD_ID in .env file.');
  process.exit(1);
}

// slash command에서 사용할 role 선택지 정의
const ROLE_CHOICES = [
  { name: 'Product Manager', value: 'Product Manager' },
  { name: 'Backend Developer', value: 'Backend Developer' },
  { name: 'Frontend Developer', value: 'Frontend Developer' },
  { name: 'Mobile Developer', value: 'Mobile Developer' },
  { name: 'QA / Tester', value: 'QA / Tester' },
  { name: 'DevOps / Infra', value: 'DevOps / Infra' },
  { name: 'Compliance / AML-KYC', value: 'Compliance / AML-KYC' },
  { name: 'UI/UX Designer', value: 'UI/UX Designer' },
  { name: 'Guest / Outsourced', value: 'Guest / Outsourced' }
];

// dev control bot이 사용할 slash command 정의
const commands = [
  // /setup : 본인의 역할(포지션)을 설정
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Set your role (position) in the team.')
    .addStringOption(option =>
      option
        .setName('role')
        .setDescription('Which role do you want to take?')
        .setRequired(true)
        .addChoices(...ROLE_CHOICES)
    ),

  // /team : 특정 역할을 가진 팀원 목록 조회
  new SlashCommandBuilder()
    .setName('team')
    .setDescription('Show members who have a specific role.')
    .addStringOption(option =>
      option
        .setName('role')
        .setDescription('Which role members do you want to see?')
        .setRequired(true)
        .addChoices(...ROLE_CHOICES)
    ),

  // /standup : 오늘 할 일 / 진행상황 / 막힌 점 기록
  new SlashCommandBuilder()
    .setName('standup')
    .setDescription('Record your daily standup (today, progress, blockers).')
    .addStringOption(option =>
      option
        .setName('today')
        .setDescription('What are you going to work on today?')
        .setRequired(true)
    )
    .addStringOption(option =>
      option
        .setName('progress')
        .setDescription('What is your current progress?')
        .setRequired(false)
    )
    .addStringOption(option =>
      option
        .setName('blockers')
        .setDescription('Is there anything blocking you?')
        .setRequired(false)
    )
].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

async function main() {
  try {
    console.log('🚀 Deploying dev_control_bot commands...');
    await rest.put(
      Routes.applicationGuildCommands(APP_ID, GUILD_ID),
      { body: commands }
    );
    console.log('✅ Successfully deployed commands for dev_control_bot!');
  } catch (error) {
    console.error('❌ Failed to deploy commands:', error);
  }
}

main();
