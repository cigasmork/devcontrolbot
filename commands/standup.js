// commands/standup.js
// /standup 명령을 처리하는 모듈입니다. standup-log 채널에 스탠드업 내용을 기록합니다.

export async function handleStandup(interaction) {
    const today = interaction.options.getString('today', true);
    const progress = interaction.options.getString('progress') ?? 'Not specified';
    const blockers = interaction.options.getString('blockers') ?? 'None';
  
    const guild = interaction.guild;
    const standupChannelName = process.env.STANDUP_CHANNEL_NAME;
  
    const channel = guild.channels.cache.find(
      ch => ch.name === standupChannelName
    );
  
    if (!channel || !channel.isTextBased()) {
      return interaction.reply({
        content: `❌ Could not find standup channel **${standupChannelName}**.`,
        ephemeral: true
      });
    }
  
    const content = [
      `📝 **Standup from ${interaction.user.tag}**`,
      '',
      `**1. Today:**`,
      today,
      '',
      `**2. Progress:**`,
      progress,
      '',
      `**3. Blockers:**`,
      blockers
    ].join('\n');
  
    await channel.send(content);
  
    return interaction.reply({
      content: `✅ Your standup has been posted in **#${standupChannelName}**.`,
      ephemeral: true
    });
  }
  