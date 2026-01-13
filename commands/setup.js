// commands/setup.js
// /setup 명령을 처리하는 모듈입니다. 유저에게 선택된 역할을 부여합니다.

export async function handleSetup(interaction) {
    const roleName = interaction.options.getString('role', true);
    const guild = interaction.guild;
  
    const role = guild.roles.cache.find(r => r.name === roleName);
    if (!role) {
      return interaction.reply({
        content: `❌ Could not find role **${roleName}**. Please make sure dev_setup_bot created roles correctly.`,
        ephemeral: true
      });
    }
  
    try {
      await interaction.member.roles.add(role);
      return interaction.reply({
        content: `✅ You are now assigned as **${roleName}**.`,
        ephemeral: true
      });
    } catch (error) {
      console.error('Failed to add role:', error);
      return interaction.reply({
        content: '⚠ Failed to assign the role. Please check the bot permissions.',
        ephemeral: true
      });
    }
  }
  