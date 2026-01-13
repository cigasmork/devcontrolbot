// commands/team.js
// /team 명령을 처리하는 모듈입니다. 특정 역할을 가진 팀원 목록을 보여줍니다.

export async function handleTeam(interaction) {
    const roleName = interaction.options.getString('role', true);
    const guild = interaction.guild;
  
    const role = guild.roles.cache.find(r => r.name === roleName);
    if (!role) {
      return interaction.reply({
        content: `❌ Could not find role **${roleName}**.`,
        ephemeral: true
      });
    }
  
    // 길드 멤버 캐시를 최신 상태로 맞추기
    await guild.members.fetch();
  
    const members = role.members;
    if (!members || members.size === 0) {
      return interaction.reply({
        content: `ℹ There is no member with role **${roleName}** yet.`,
        ephemeral: true
      });
    }
  
    const list = members.map(m => `• ${m.user.tag}`).join('\n');
  
    return interaction.reply({
      content: `👥 Members with role **${roleName}**:\n${list}`,
      ephemeral: true
    });
  }
  