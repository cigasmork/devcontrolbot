// index.js
// dev_control_bot: 온보딩, /setup, /team, /standup, DM 기반 스탠드업, 스케줄 요약까지 담당하는 메인 파일입니다.

import 'dotenv/config';
import {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType
} from 'discord.js';
import cron from 'node-cron';

// .env 에서 환경 변수 로드
const {
  DISCORD_TOKEN,
  GUILD_ID,
  STANDUP_CHANNEL_NAME,
  WELCOME_CHANNEL_NAME,
  DEV_DOCS_URL
} = process.env;

// 필수 환경 변수 체크
if (!DISCORD_TOKEN || !GUILD_ID) {
  console.error('❌ Please set DISCORD_TOKEN and GUILD_ID in .env');
  process.exit(1);
}

// 채널 이름 기본값 설정
const STANDUP_CHANNEL = STANDUP_CHANNEL_NAME || 'standup-log';
const WELCOME_CHANNEL = WELCOME_CHANNEL_NAME || '🤝-team-meeting';

// 스탠드업 대상 역할 목록 (DM 받을 역할들)
const STANDUP_ROLES = [
  'Product Manager',
  'Backend Developer',
  'Frontend Developer',
  'Mobile Developer',
  'QA / Tester',
  'DevOps / Infra',
  'Compliance / AML-KYC',
  'UI/UX Designer',
  'Admin'
];

// /standup 명령을 실행할 수 있는 역할
const ALLOWED_TRIGGER_ROLES = [
  'Admin',
  'Product Manager'
];

// /setup 으로 선택 가능한 역할 목록
const SETUP_CHOICES = [
  'Product Manager',
  'Backend Developer',
  'Frontend Developer',
  'Mobile Developer',
  'QA / Tester',
  'DevOps / Infra',
  'Compliance / AML-KYC',
  'UI/UX Designer',
  'Guest / Outsourced'
];

// 각 길드별 스탠드업 상태 저장용 메모리 구조
// guildId -> { date, channelId, targets:Set<userId>, responded:{[userId]: { raw, blockers }} }
const standupState = {};

// 디스코드 클라이언트 설정 (길드, 멤버, 메시지, DM 등 접근)
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Channel],

  // 🔥 v15용 – 멤버 전체 요청(opcode 8) 차단
  memberServerPresence: false
});


// YYYY-MM-DD 형식의 오늘 날짜 키 생성 함수
const getTodayKey = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// ---------- ready 이벤트: 봇 시작시 초기 설정 ----------

client.once('ready', async () => {
  console.log(`✅ dev_control_bot logged in as ${client.user.tag}`);

  let guild;
  try {
    guild = await client.guilds.fetch(GUILD_ID);
    console.log(`🔧 Connected to guild: ${guild.id} / ${guild.name}`);
  } catch (err) {
    console.error('❌ Cannot find guild with given GUILD_ID.', err);
    return;
  }

  // 길드 슬래시 커맨드 등록: /standup
  try {
    await guild.commands.create({
      name: 'standup',
      description: 'Start today\'s daily standup (DM-based).'
    });
    console.log('✅ /standup command registered (guild command)');
  } catch (err) {
    console.error('❌ Failed to register /standup command:', err);
  }

  // 길드 슬래시 커맨드 등록: /setup
  try {
    await guild.commands.create({
      name: 'setup',
      description: 'Set up your primary role for this team.',
      options: [
        {
          name: 'role',
          description: 'Your primary role in the remittance team',
          type: 3, // STRING
          required: true,
          choices: SETUP_CHOICES.map((name) => ({ name, value: name }))
        }
      ]
    });
    console.log('✅ /setup command registered (guild command)');
  } catch (err) {
    console.error('❌ Failed to register /setup command:', err);
  }

  // 길드 슬래시 커맨드 등록: /team
  try {
    await guild.commands.create({
      name: 'team',
      description: 'Show team members grouped by role.'
    });
    console.log('✅ /team command registered (guild command)');
  } catch (err) {
    console.error('❌ Failed to register /team command:', err);
  }

  // 매일 10:00 (Asia/Ho_Chi_Minh) 스케줄 스탠드업 시작
  cron.schedule(
    '0 10 * * *',
    async () => {
      console.log('⏰ [10:00] Triggering scheduled daily standup...');
      await startStandupForGuild(guild, '🤖 (scheduled 10:00)', true);
    },
    { timezone: 'Asia/Ho_Chi_Minh' }
  );

  // 매일 18:00 (Asia/Ho_Chi_Minh) 미응답/블로커 요약
  cron.schedule(
    '0 18 * * *',
    async () => {
      console.log('⏰ [18:00] Sending standup pending list & blockers summary...');
      await sendStandupSummary(guild);
    },
    { timezone: 'Asia/Ho_Chi_Minh' }
  );

  console.log('🕒 Daily standup scheduled at 10:00 & 18:00 (Asia/Ho_Chi_Minh)');
});

// ---------- Onboarding: 새 멤버 입장 처리 ----------

client.on('guildMemberAdd', async (member) => {
  // 봇 계정은 스킵
  if (member.user.bot) return;

  const guild = member.guild;
  console.log(`👋 New member joined: ${member.user.tag}`);

  const docsLine = DEV_DOCS_URL
    ? `- Dev docs: ${DEV_DOCS_URL}`
    : '- Dev docs: (to be shared later)';

  // 1) DM으로 온보딩 메시지 전송 (영문)
  try {
    const dm = await member.createDM();
    await dm.send(
      [
        `👋 Hi, welcome to the **${guild.name}** remittance team Discord!`,
        '',
        'This server is used for:',
        '- Team communication and announcements',
        '- Development / QA / Design / Ops collaboration',
        '- Daily standups and sharing blockers',
        '',
        '1️⃣ First, please set your primary role using the `/setup` command in the server.',
        '',
        'Example:',
        '`/setup role:Backend Developer`',
        '',
        '2️⃣ Key channels:',
        `- #${WELCOME_CHANNEL} : Welcome, team meetings, and announcements`,
        `- #${STANDUP_CHANNEL} : Daily standup logs`,
        docsLine,
        '',
        '3️⃣ Please review the dev docs (environment, branching strategy, conventions, etc.) using the link above.',
        '',
        'If you have any questions or need help, feel free to reach out to the team lead or PM 🙌'
      ].join('\n')
    );
  } catch (err) {
    console.error(`❌ Failed to DM new member ${member.user.tag}:`, err);
  }

  // 2) 웰컴 채널에 환영 메시지 전송 (영문)
  const welcomeChannel = getWelcomeChannel(guild);
  if (welcomeChannel) {
    const docsInline = DEV_DOCS_URL
      ? `\nDev docs: ${DEV_DOCS_URL}`
      : '';
    await welcomeChannel.send(
      [
        `🎉 Welcome, <@${member.user.id}> joined the server!`,
        '',
        'Please set your role using the `/setup` command.',
        'Example: `/setup role:Backend Developer`',
        docsInline
      ].join('\n')
    );
  }
});

// ---------- Slash commands: /standup, /setup, /team ----------

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({
      content: '❌ This command can only be used in a guild.',
      ephemeral: true
    });
    return;
  }

  // /standup: 스탠드업 시작 (권한 있는 역할만 가능)
  if (interaction.commandName === 'standup') {
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({
        content: '❌ Could not resolve your member info.',
        ephemeral: true
      });
      return;
    }

    const hasPermission = member.roles.cache.some((role) =>
      ALLOWED_TRIGGER_ROLES.includes(role.name)
    );

    if (!hasPermission) {
      await interaction.reply({
        content: [
          '🚫 You are not allowed to start standup.',
          `Allowed roles: ${ALLOWED_TRIGGER_ROLES.map((r) => `\`${r}\``).join(', ')}`
        ].join('\n'),
        ephemeral: true
      });
      return;
    }

    await interaction.reply({
      content: '⏳ Starting today\'s standup... DMs will be sent to participants.',
      ephemeral: true
    });

    const msg = await startStandupForGuild(guild, `<@${interaction.user.id}>`, false);
    const standupChannel = getStandupChannel(guild);
    if (standupChannel) {
      await standupChannel.send(msg);
    }
  }

  // /setup: 본인 역할 설정 + 온보딩 체크리스트 DM
  if (interaction.commandName === 'setup') {
    const roleName = interaction.options.getString('role', true);
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({
        content: '❌ Could not resolve your member info.',
        ephemeral: true
      });
      return;
    }

    const role = guild.roles.cache.find((r) => r.name === roleName);
    if (!role) {
      await interaction.reply({
        content: `❌ Role \`${roleName}\` not found in this server. Please ask an Admin to create it.`,
        ephemeral: true
      });
      return;
    }

    try {
      await member.roles.add(role);
      await interaction.reply({
        content: `✅ Your role has been set: \`${roleName}\``,
        ephemeral: true
      });

      // 온보딩 체크리스트 DM (영문)
      try {
        const dm = await member.createDM();
        const docsLine = DEV_DOCS_URL
          ? `- Dev docs: ${DEV_DOCS_URL}`
          : '- Dev docs: (to be shared later)';

        await dm.send(
          [
            '✅ Your role has been set successfully!',
            '',
            'Here is your onboarding checklist 👇',
            '',
            '1️⃣ Development environment',
            '- Confirm Node / package manager versions',
            '- Understand how .env / secrets are managed',
            '',
            '2️⃣ Git / branching strategy',
            '- Learn the main / develop / feature branch strategy',
            '- Understand PR rules and review process',
            '',
            '3️⃣ Issue / task board',
            '- Locate Jira or your issue tracking tool',
            '- Understand priority, sprint process, and how tasks are assigned',
            '',
            '4️⃣ Key channels',
            `- #${WELCOME_CHANNEL} : Team announcements / meetings`,
            `- #${STANDUP_CHANNEL} : Daily standups`,
            docsLine,
            '',
            '5️⃣ Domain / business context',
            '- Understand the basic remittance and FX flow',
            '- Review AML / KYC related constraints per country/region',
            '',
            'If you hit any blockers, share them in standup or in the proper channel so the team can help quickly 🙌'
          ].join('\n')
        );
      } catch (err) {
        console.error(`❌ Failed to send onboarding checklist to ${member.user.tag}:`, err);
      }
    } catch (err) {
      console.error(`❌ Failed to add role ${roleName} to ${member.user.tag}:`, err);
      await interaction.reply({
        content: '❌ An error occurred while assigning your role. Please contact an admin.',
        ephemeral: true
      });
    }
  }

  // /team: 역할별 팀원 목록 출력
  if (interaction.commandName === 'team') {
    await handleTeamCommand(interaction, guild);
  }
});

// /team 명령 구현: SETUP_CHOICES 기준으로 역할별 유저 그룹 표시
async function handleTeamCommand(interaction, guild) {
  await interaction.deferReply({ ephemeral: true });

  await guild.members.fetch();

  const roleMap = {};
  for (const roleName of SETUP_CHOICES) {
    roleMap[roleName] = [];
  }

  guild.members.cache.forEach((member) => {
    if (member.user.bot) return;

    for (const roleName of SETUP_CHOICES) {
      const hasRole = member.roles.cache.some((r) => r.name === roleName);
      if (hasRole) {
        roleMap[roleName].push(member);
      }
    }
  });

  const lines = [];
  lines.push('👥 **Current team members by role**');
  lines.push('');

  let anyRoleShown = false;

  for (const roleName of SETUP_CHOICES) {
    const members = roleMap[roleName];
    if (!members || members.length === 0) continue;

    anyRoleShown = true;
    const mentions = members.map((m) => `<@${m.user.id}>`).join(', ');

    lines.push(`**${roleName}**`);
    lines.push(mentions);
    lines.push('');
  }

  if (!anyRoleShown) {
    lines.push('No members have set their role via `/setup` yet.');
  }

  await interaction.editReply({
    content: lines.join('\n')
  });
}

// ---------- DM 메시지로 들어오는 스탠드업 응답 처리 ----------

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (message.channel.type !== ChannelType.DM) return;

  const today = getTodayKey();

  for (const [guildId, state] of Object.entries(standupState)) {
    if (state.date !== today) continue;
    if (!state.targets.has(message.author.id)) continue;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) continue;

    const channel = guild.channels.cache.get(state.channelId);
    if (!channel || channel.type !== ChannelType.GuildText) continue;

    if (state.responded[message.author.id]) {
      await message.reply('ℹ️ Your standup for today has already been recorded.');
      continue;
    }

    const raw = message.content.trim();
    const blockers = extractBlockers(raw);

    state.responded[message.author.id] = { raw, blockers };

    await channel.send({
      content: `
🧍 <@${message.author.id}> — Daily standup (${today})

${formatStandupMessage(raw)}
      `.trim()
    });

    await message.reply('✅ Your standup has been recorded. Thank you!');
  }
});

// ---------- 공통 헬퍼 함수들 ----------

// standup-log 텍스트 채널 찾기
function getStandupChannel(guild) {
  return guild.channels.cache.find(
    (ch) => ch.type === ChannelType.GuildText && ch.name === STANDUP_CHANNEL
  );
}

// 웰컴 텍스트 채널 찾기
function getWelcomeChannel(guild) {
  return guild.channels.cache.find(
    (ch) => ch.type === ChannelType.GuildText && ch.name === WELCOME_CHANNEL
  );
}

// 스탠드업 시작 (수동/자동 공통 로직)
async function startStandupForGuild(guild, initiatedBy, isScheduled) {
  const today = getTodayKey();
  const existing = standupState[guild.id];

  // 같은 날에 이미 스탠드업이 활성화된 경우
  if (existing && existing.date === today) {
    const standupChannel = guild.channels.cache.get(existing.channelId) || getStandupChannel(guild);
    const msg = `⚠️ Standup for **${today}** is already active.\nParticipants: **${existing.targets.size}**, Responded: **${Object.keys(existing.responded).length}**.`;
    if (standupChannel) {
      await standupChannel.send(msg);
    } else {
      console.warn('⚠️ standup-log channel not found while reporting existing standup.');
    }
    return msg;
  }

  const standupChannel = getStandupChannel(guild);
  if (!standupChannel) {
    const msg = `❌ Could not find standup channel named \`${STANDUP_CHANNEL}\`. Please create it or set STANDUP_CHANNEL_NAME in .env.`;
    console.error(msg);
    return msg;
  }

  await guild.members.fetch();

  const participants = guild.members.cache.filter((member) => {
    if (member.user.bot) return false;
    return member.roles.cache.some((role) =>
      STANDUP_ROLES.includes(role.name)
    );
  });

  if (!participants.size) {
    const msg = '⚠️ No members found with standup roles. Please check STANDUP_ROLES.';
    await standupChannel.send(msg);
    return msg;
  }

  const targets = new Set(participants.map((m) => m.user.id));
  const responded = {};

  standupState[guild.id] = {
    date: today,
    channelId: standupChannel.id,
    targets,
    responded
  };

  let successCount = 0;
  for (const member of participants.values()) {
    try {
      const dm = await member.createDM();
      await dm.send(
        [
          `Daily standup for **${guild.name}** 🌅`,
          '',
          'Please answer these three questions in **ONE message** using this format:',
          '',
          'Yesterday: ...',
          'Today: ...',
          'Blockers: ...',
          '',
          `Your response will be posted in the #${STANDUP_CHANNEL} channel.`
        ].join('\n')
      );
      successCount++;
    } catch (err) {
      console.error(`❌ Failed to DM ${member.user.tag}:`, err);
    }
  }

  const msgLines = [
    `✅ Standup started for **${today}** (${initiatedBy}).`,
    `DMs were sent to **${successCount}** members.`,
    `As they respond, their standups will appear in <#${standupChannel.id}>.`,
    isScheduled ? '⏱ Trigger: scheduled at 10:00 (Asia/Ho_Chi_Minh).' : '⏱ Trigger: manual /standup.'
  ];

  const msg = msgLines.join('\n');
  await standupChannel.send(msg);
  return msg;
}

// 18:00 에 스탠드업 미제출자 + 블로커 요약 전송
async function sendStandupSummary(guild) {
  const today = getTodayKey();
  const standupChannel = getStandupChannel(guild);

  if (!standupChannel) {
    console.error(`❌ Cannot find standup-log (${STANDUP_CHANNEL}) channel for summary.`);
    return;
  }

  const state = standupState[guild.id];

  if (!state || state.date !== today) {
    await standupChannel.send(
      `ℹ️ No standup was started today (**${today}**), so there is no pending list or blockers summary.`
    );
    return;
  }

  const allTargets = [...state.targets];
  const respondedIds = Object.keys(state.responded);
  const notDoneIds = allTargets.filter((id) => !respondedIds.includes(id));

  const lines = [];

  // 미제출자 리스트
  if (!notDoneIds.length) {
    lines.push(`🎉 All standup participants have submitted their updates for **${today}**! Great job!`);
  } else {
    lines.push(`⏰ Standup pending list for **${today}** (18:00 Asia/Ho_Chi_Minh)`);
    lines.push('');
    lines.push('The following members have **not submitted** their standup yet:');
    lines.push('');
    lines.push(notDoneIds.map((id) => `<@${id}>`).join(' '));
  }

  // 블로커 요약
  const blockerEntries = [];
  for (const [userId, info] of Object.entries(state.responded)) {
    if (!info.blockers) continue;
    if (!hasMeaningfulBlocker(info.blockers)) continue;
    blockerEntries.push({ userId, text: info.blockers });
  }

  if (!blockerEntries.length) {
    lines.push('');
    lines.push(`✅ No blockers reported today (**${today}**).`);
  } else {
    lines.push('');
    lines.push(`🚧 Blockers reported today (**${today}**):`);
    lines.push('');
    for (const entry of blockerEntries) {
      lines.push(`<@${entry.userId}>:`);
      lines.push(entry.text.trim());
      lines.push('');
    }
  }

  await standupChannel.send(lines.join('\n'));
}

// DM 텍스트에서 "Blockers" 섹션만 추출
function extractBlockers(raw) {
  const lines = raw.split(/\r?\n/);
  let idx = lines.findIndex((line) =>
    line.trim().toLowerCase().startsWith('blocker')
  );

  if (idx === -1) return null;

  let firstLine = lines[idx];
  let content = firstLine.replace(/blockers?\s*:/i, '').trim();

  if (idx + 1 < lines.length) {
    const rest = lines.slice(idx + 1).join('\n').trim();
    if (rest) {
      content = content ? `${content}\n${rest}` : rest;
    }
  }

  if (!content) return null;
  return content;
}

// "의미 있는" 블로커인지(단순 none/no blockers 제외) 판단
function hasMeaningfulBlocker(text) {
  if (!text) return false;
  const norm = text.trim().toLowerCase();
  if (!norm) return false;

  const trivial = [
    'none',
    'no',
    'no blockers',
    'no blocker',
    'nothing',
    'n/a',
    'na'
  ];

  if (trivial.includes(norm)) return false;
  if (norm.startsWith('none ')) return false;
  if (norm.startsWith('no blockers')) return false;

  return true;
}

// 스탠드업 DM 포맷 정리 (yesterday/today/blockers 없으면 기본 포맷으로 감싸기)
function formatStandupMessage(raw) {
  const lower = raw.toLowerCase();
  if (
    !lower.includes('yesterday:') &&
    !lower.includes('today:') &&
    !lower.includes('blockers:')
  ) {
    return [
      'Yesterday:',
      raw,
      '',
      'Today:',
      '(not provided)',
      '',
      'Blockers:',
      '(not provided)'
    ].join('\n');
  }

  return raw;
}

// 디스코드 로그인
client.login(DISCORD_TOKEN);
