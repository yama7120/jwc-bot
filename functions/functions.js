import { EmbedBuilder } from 'discord.js';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';

import config from '../config/config.js';
import config_coc from '../config/config_coc.js';
import schedule from '../config/schedule.js';
import * as fGetWars from './fGetWars.js';
import * as fRanking from './fRanking.js';
import * as fTeamLogo from './fTeamLogo.js';
import { getWeekNow as getWeekNowFromCache } from './weekNow.js';

/**
 * チャンネルへ安全にメッセージを送信するユーティリティ。
 * チャンネルが見つからない・権限がない場合はエラーログを出して握りつぶす。
 * @param {Client} client - Discord Client
 * @param {string} channelId - 送信先チャンネルID
 * @param {object} payload - send() に渡す引数 (例: { embeds: [...] })
 * @param {string} [label] - ログ用ラベル (どこから呼ばれたか)
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function safeSend(client, channelId, payload, label = '') {
  try {
    const channel = client.channels.cache.get(channelId);
    if (!channel) {
      console.warn(`⚠️ [safeSend]${label ? ` (${label})` : ''} チャンネルが見つかりません: ${channelId}`);
      return null;
    }
    return await channel.send(payload);
  } catch (error) {
    console.error(`❌ [safeSend]${label ? ` (${label})` : ''} 送信失敗 ch=${channelId}:`, error.message);
    return null;
  }
}
export { safeSend };

function maintenance(interaction) {
  try {
    const send = (content) => {
      // Prefer followUp only when interaction is already replied/deferred
      if (
        typeof interaction.followUp === 'function' &&
        (interaction.deferred || interaction.replied)
      ) {
        return interaction.followUp({ content });
      }
      if (typeof interaction.reply === 'function') {
        return interaction.reply({ content });
      }
      if (interaction.channel?.isTextBased?.()) {
        return interaction.channel.send(content);
      }
    };

    if (isYama(interaction.user.id)) {
      send(`*under maintenance...*`);
      // allow Yama to proceed (no return true)
    } else {
      send(`*under maintenance...*`);
      return true; // block others
    }
  } catch (e) {
    console.error('maintenance notice failed:', e);
  }
}
export { maintenance };

function isYama(iSenderId) {
  if (iSenderId == config.yamaId) {
    return true;
  } else if (iSenderId != config.yamaId) {
    return false;
  }
}

async function getWeekNow(league) {
  return getWeekNowFromCache(league);
}
export { getWeekNow };

async function countHeroEquipment(arrEquipmentInAttack) {
  let commonCount = 0;
  let epicCount = 0;
  let legendaryCount = 0;

  // 装備名からタイプを取得するためのマップを作成
  const equipmentMap = {};
  config_coc.heroEquipments.forEach((equipment) => {
    equipmentMap[equipment.name] = equipment.type;
  });

  arrEquipmentInAttack.forEach((hero) => {
    if (hero.equipment) {
      hero.equipment.forEach((item) => {
        const type = equipmentMap[item];
        if (type === 'common') {
          commonCount++;
        } else if (type === 'epic') {
          epicCount++;
        } else if (type === 'legendary') {
          legendaryCount++;
        }
      });
    }
  });

  const countEquip = {
    common: commonCount,
    epic: epicCount,
    legendary: legendaryCount,
  };
  return countEquip;
}
export { countHeroEquipment };

function countStarsLegend(diffTrophies) {
  let stars = -1;
  if (Math.abs(diffTrophies) == 40) {
    stars = 3;
  } else if (32 >= Math.abs(diffTrophies) && Math.abs(diffTrophies) >= 16) {
    stars = 2;
  } else if (15 >= Math.abs(diffTrophies) && Math.abs(diffTrophies) >= 5) {
    stars = 1;
  } else if (4 >= Math.abs(diffTrophies) && Math.abs(diffTrophies) >= 0) {
    stars = 0;
  }
  return stars;
}
export { countStarsLegend };

function countStarsNonLegend(diffTrophies) {
  let stars = -1;
  if (diffTrophies == 0) {
    stars = 3;
  } else if (24 >= diffTrophies && diffTrophies >= 8) {
    stars = 2;
  } else if (35 >= diffTrophies && diffTrophies >= 25) {
    stars = 1;
  } else if (diffTrophies == 40) {
    stars = 0;
  }
  return stars;
}
export { countStarsNonLegend };

async function createEmbedLegends(client, nDisplay, locationId, prefetched) {
  if (nDisplay == null) {
    nDisplay = 25;
  }

  const scPlayersLegend = prefetched?.players ?? [];
  const unixTime = prefetched?.unixTime ?? Math.round(Date.now() / 1000);

  let arrDescription = [];
  await Promise.all(
    scPlayersLegend.map(async (scPlayer, index) => {
      if (index < nDisplay) {
        arrDescription[index] = `${scPlayer.rank}. `;

        // リーグの絵文字を取得
        const leagueTier = config_coc.leagueTiers.find(
          (tier) => tier.id === scPlayer.leagueTier.id,
        );
        const leagueEmoji = leagueTier ? leagueTier.emote : '';

        arrDescription[index] += ` ${leagueEmoji} **${scPlayer.trophies}**`;
        arrDescription[index] += ` _x${scPlayer.attackWins}_`;

        let diffRank = scPlayer.rank - scPlayer.previousRank;
        if (diffRank < 0) {
          arrDescription[index] += ` ${config.emote.up}${-diffRank}`;
        } else if (diffRank > 0) {
          arrDescription[index] += ` ${config.emote.down}${diffRank}`;
        } else {
          arrDescription[index] += ` :white_small_square:${diffRank}`;
        }

        arrDescription[index] += ` ${config.emote.thn[config.lvTH]}`;
        arrDescription[index] += ` **${nameReplacer(scPlayer.name)}**`;
        let mongoAcc = await client.clientMongo
          .db('jwc')
          .collection('accounts')
          .findOne(
            { tag: scPlayer.tag },
            { projection: { homeClanAbbr: 1, _id: 0 } },
          );
        let homeTeamAbbr = '';
        if (mongoAcc != null) {
          homeTeamAbbr = mongoAcc.homeClanAbbr.j = ''
            ? ''
            : mongoAcc.homeClanAbbr.j;
          if (homeTeamAbbr != '') {
            arrDescription[index] +=
              ` | ${config.emote.jwc}${String(homeTeamAbbr).toUpperCase()}`;
          }
        }

        arrDescription[index] += `\n`;
      }
    }),
  );

  let pages = Math.ceil(nDisplay / 25);

  let arrEmbed = [];

  for (let i = 0; i < pages; i++) {
    let embed = new EmbedBuilder();
    embed.setColor(config.color.main);
    let title = '';
    if (locationId == config_coc.locationId.japan) {
      title = `${config.emote.legend} **JAPANESE LEGENDS :flag_jp:**`;
    } else {
      title = `${config.emote.legend} **GLOBAL LEGENDS :globe_with_meridians:**`;
    }
    embed.setTitle(title);

    arrEmbed[i] = {};
    let description = '';
    arrDescription.forEach((value, index) => {
      if (index >= 25 * i && index < 25 * (i + 1)) {
        description += value;
      }
    });
    description += `\n`;
    description += `<t:${unixTime}:f>\n`;
    embed.setDescription(description);

    let footer = `The End of Last Day`;
    footer += ` | Page ${i + 1} of ${pages}`;
    embed.setFooter({ text: footer, iconURL: config.urlImage.jwc });
    arrEmbed[i] = embed;
  }

  return arrEmbed;
}
export { createEmbedLegends };

function tagReplacer(tag) {
  let tagNew =
    tag.includes('#') || tag.includes('＃')
      ? tag.replace('＃', '#')
      : '#' + tag;
  // 小文字 o も大文字化後に 0 へ（clashofclans.js の formatTag と同順）
  return tagNew.toUpperCase().replace(/O/g, '0');
}
export { tagReplacer };

/** Discord autocomplete label (team_name 未設定時に "ABBR: null" にならない). */
function formatTeamAutocompleteName(clanAbbr, teamName) {
  const abbr = String(clanAbbr ?? '').toUpperCase();
  if (!abbr) return '—';
  const name =
    teamName != null && String(teamName).trim() !== ''
      ? String(teamName).trim()
      : null;
  if (!name) return abbr;
  return `${abbr}: ${name}`;
}
export { formatTeamAutocompleteName };

/** Discord autocomplete label for war match (result.state を [inWar] 形式で付与). */
function formatMatchAutocompleteName(war) {
  const base = `${war.name_match || war.match} - ${war.clan_abbr.toUpperCase()} vs. ${war.opponent_abbr.toUpperCase()}`;
  const state = war.result?.state;
  if (state) return `${base} [${state}]`;
  return base;
}
export { formatMatchAutocompleteName };

/** チーム autocomplete 用の部分一致（大文字小文字を区別しない）. */
function teamMatchesAutocompleteFilter(team, focusedValue) {
  const q = String(focusedValue ?? '').trim().toLowerCase();
  if (!q) return true;
  const abbr = String(team.clan_abbr ?? team.team_abbr ?? '').toLowerCase();
  if (abbr.includes(q)) return true;
  const teamName = String(team.team_name ?? '').toLowerCase();
  if (teamName.includes(q)) return true;
  const clanName = String(team.clan_name ?? '').toLowerCase();
  return clanName.includes(q);
}
export { teamMatchesAutocompleteFilter };

/** team オプションの値を clan_abbr に正規化（表示ラベル誤入力対策）. */
function normalizeTeamAbbrFromOption(raw) {
  if (raw == null || raw === '') return '';
  let s = String(raw).trim();
  const colon = s.indexOf(':');
  if (colon > 0) {
    s = s.slice(0, colon).trim();
  }
  return s.toLowerCase();
}
export { normalizeTeamAbbrFromOption };

function nameReplacer(name) {
  let nameNew = String(name)
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/`/g, '\\`');
  return nameNew;
}
export { nameReplacer };

async function getAccInfoTitle(scPlayer) {
  //console.dir(scPlayer.troops);
  let title = '';
  title = `${config.emote.thn[scPlayer.townHallLevel]}`;
  title += `  ${nameReplacer(scPlayer.name)}`;
  return title;
}
export { getAccInfoTitle };

async function getAccInfoDescriptionMain(scPlayer, formatLength) {
  let description = '';
  const urlPlayer = `https://link.clashofclans.com/jp?action=OpenPlayerProfile&tag=${scPlayer.tag.slice(1)}`;
  if (formatLength == 'long') {
    if (
      scPlayer.townHallLevel == 12 ||
      scPlayer.townHallLevel == 13 ||
      scPlayer.townHallLevel == 14 ||
      scPlayer.townHallLevel == 15 ||
      scPlayer.townHallLevel == 17
    ) {
      if (scPlayer.townHallWeaponLevel === undefined) {
        description = `[__${scPlayer.tag}__](${urlPlayer}) TH${scPlayer.townHallLevel}\n`;
      } else {
        description = `[__${scPlayer.tag}__](${urlPlayer}) TH${scPlayer.townHallLevel}-${scPlayer.townHallWeaponLevel}\n`;
      }
    } else {
      description = `[__${scPlayer.tag}__](${urlPlayer}) TH${scPlayer.townHallLevel}\n`;
    }
  } else if (formatLength == 'short') {
    description = config.emote.thn[scPlayer.townHallLevel];
    description += ' ';
    description += `**${nameReplacer(scPlayer.name)}**`;
    description += ` [__${scPlayer.tag}__](${urlPlayer})\n`;
  }
  return description;
}
export { getAccInfoDescriptionMain };

async function getAccInfoDescriptionWar(clientCoc, scPlayer, formatLength) {
  let description = '';

  if (scPlayer.inClan == false) {
    description += `*not in any clans*\n`;
  } else if (scPlayer.inClan == true) {
    description += `${nameReplacer(scPlayer.clan.name)}\n`;
    if (formatLength == 'long') {
      description += '\n';
      description += '* **WAR**\n';
    }
    let clanWar = null;
    try {
      clanWar = await clientCoc.getCurrentWar(scPlayer.clan.tag);
      //console.dir(clanWar);
    } catch (error) {
      if (error.reason != 'notFound') {
        description += `error: *${error.reason}*\n`;
      }
    }
    if (clanWar != null) {
      if (clanWar.state == 'preparation' || clanWar.state == 'inWar') {
        const clanWarMember = clanWar.getMember(scPlayer.tag);
        if (clanWarMember != null) {
          const startTimeJstDate = toZonedTime(clanWar.startTime, 'Asia/Tokyo');
          const startTimeJstStr = format(startTimeJstDate, 'M/d HH:mm');
          const startTimeUnix = new Date(clanWar.startTime).getTime() / 1000;
          const endTimeJstDate = toZonedTime(clanWar.endTime, 'Asia/Tokyo');
          const endTimeJstStr = format(endTimeJstDate, 'M/d HH:mm');
          const endTimeUnix = new Date(clanWar.endTime).getTime() / 1000;
          description += `_in war until ${endTimeJstStr}_ <t:${endTimeUnix}:R>\n`;
          if (clanWar.state == 'preparation') {
            description += `_preparation until ${startTimeJstStr}_ <t:${startTimeUnix}:R>\n`;
          } else if (clanWar.state == 'inWar') {
            if (formatLength == 'long') {
              let inSCCWL = null;
              try {
                let clanWarLeagueGroup = await clientCoc.getClanWarLeagueGroup(
                  scPlayer.clan.tag,
                );
                inSCCWL = true;
                if (clanWarLeagueGroup.state == 'inWar') {
                  description += await createDescriptionAttacksSCCWL(
                    clientCoc,
                    clanWarLeagueGroup,
                    scPlayer,
                  );
                }
              } catch (error) {
                if (error.reason == 'notFound') {
                  inSCCWL = false;
                }
              }

              if (inSCCWL == false) {
                try {
                  //let clanWar = await clientCoc.getCurrentWar(scPlayer.clan.tag);
                  if (clanWar.state == 'inWar') {
                    description += await createDescriptionAttacks(
                      clanWar,
                      clanWarMember,
                      scPlayer,
                    );
                  }
                } catch (error) {}
              }
            } else if (formatLength == 'short') {
              description += await createDescriptionAttacks(
                clanWar,
                clanWarMember,
                scPlayer,
              );
            }
          }
        } else if (clanWarMember == null) {
          description += '*not in war*\n';
        }
      } else {
        description += `*${clanWar.state}*\n`;
        //console.dir(clanWar);
      }
    }
  } else {
    description += `*error*\n`;
  }
  return description;
}
export { getAccInfoDescriptionWar };

async function createDescriptionAttacks(clanWar, clanWarMember, scPlayer) {
  let description = '';
  if (
    clanWar.clan.tag == scPlayer.clan.tag ||
    clanWar.opponent.tag == scPlayer.clan.tag
  ) {
    if (clanWarMember != null) {
      if (clanWar.attacksPerMember == 2) {
        if (clanWarMember.attacks.length == 2) {
          description += await createDescriptionAttack(
            clanWarMember.attacks[0],
          );
          description += await createDescriptionAttack(
            clanWarMember.attacks[1],
          );
        } else if (clanWarMember.attacks.length == 1) {
          description += await createDescriptionAttack(
            clanWarMember.attacks[0],
          );
          description += `${config.emote.sword} **1 attack remaining**\n`;
        } else {
          description += `${config.emote.sword} ${config.emote.sword} **2 attacks remaining**\n`;
        }
      } else if (clanWar.attacksPerMember == 1) {
        if (clanWarMember.attacks.length == 1) {
          description += await createDescriptionAttack(
            clanWarMember.attacks[0],
          );
        } else {
          description += `${config.emote.sword} **1 attack remaining**\n`;
        }
      }
    } else {
      //description += `*not in war*\n`;
    }
  }
  return description;
}

async function createDescriptionAttacksSCCWL(
  clientCoc,
  clanWarLeagueGroup,
  scPlayer,
) {
  let description = '';
  let arrDescription = [];
  await Promise.all(
    clanWarLeagueGroup.rounds.map(async (round, index) => {
      arrDescription[index] = '';
      await Promise.all(
        round.warTags.map(async (warTag) => {
          let clanWar = await clientCoc.getClanWarLeagueRound(warTag);
          if (clanWar.state == 'warEnded' || clanWar.state == 'inWar') {
            if (
              clanWar.clan.tag == scPlayer.clan.tag ||
              clanWar.opponent.tag == scPlayer.clan.tag
            ) {
              const clanWarMember = await clanWar.getMember(scPlayer.tag);
              arrDescription[index] += `DAY ${index + 1}: `;
              if (clanWarMember != null) {
                if (clanWarMember.attacks.length > 0) {
                  arrDescription[index] += await createDescriptionAttack(
                    clanWarMember.attacks[0],
                  );
                } else {
                  arrDescription[index] +=
                    `${config.emote.sword} **1 attack remaining**\n`;
                }
              } else {
                arrDescription[index] += `*not in war*\n`;
              }
            }
          }
        }),
      );
    }),
  );
  arrDescription.forEach(function (value, index) {
    if (value != '') {
      description += `${arrDescription[index]}`;
    }
  });
  return description;
}

async function createDescriptionAttack(clanWarAttack) {
  let description = '';
  let star = ['', '', ''];
  let destruction = clanWarAttack.destruction;
  let left = 180 - clanWarAttack.duration;
  //if (destruction == 100) {
  //  description += ':boom: ';
  //};
  if (clanWarAttack.stars == 0) {
    star[0] = config.emote.starGray;
    star[1] = config.emote.starGray;
    star[2] = config.emote.starGray;
  } else if (clanWarAttack.stars == 1) {
    star[0] = config.emote.star;
    star[1] = config.emote.starGray;
    star[2] = config.emote.starGray;
  } else if (clanWarAttack.stars == 2) {
    star[0] = config.emote.star;
    star[1] = config.emote.star;
    star[2] = config.emote.starGray;
  } else if (clanWarAttack.stars == 3) {
    star[0] = config.emote.star;
    star[1] = config.emote.star;
    star[2] = config.emote.star;
  }
  description += `${star[0]}${star[1]}${star[2]}  **${destruction}%**  _${left}″ left_\n`;
  return description;
}

async function getAccInfoDescriptionHeroes(scPlayer, showAllEquipment, format) {
  let description = '';
  const logUnknownEquipment = (equipmentName, heroName = 'unknown') => {
    console.error(
      `[getAccInfoDescriptionHeroes] unknown hero equipment: ${equipmentName} (hero: ${heroName}, player: ${scPlayer?.name ?? 'unknown'}, tag: ${scPlayer?.tag ?? 'unknown'})`,
    );
  };

  if (!scPlayer.heroes) {
    return '*ERROR*\n';
  }

  if (format == 'long') {
    description += '\n';
    description += '* **HEROES**\n';
  }

  let hasHeroes = false;
  let hasHeroEquipments = false;

  const homeHeroNames = new Set(config_coc.heroes.map((hero) => hero.name));

  let arrEqName = [];
  scPlayer.heroes.map((hero) => {
    const isHomeHero =
      hero.village == 'home' || homeHeroNames.has(hero.name);
    if (isHomeHero) {
      //console.log(hero.name, hero.isLoaded);

      hasHeroes = true;
      const foundHero = config_coc.heroes.find(
        (hero_config) => hero_config.name == hero.name,
      );
      if (!foundHero) {
        console.warn(`[getAccInfoDescriptionHeroes] unknown hero: ${hero.name}`);
        description += `[${hero.name}] `;
        return;
      }
      description += foundHero.emote;
      const heroMaxLevelKeyByName = {
        'Barbarian King': 'barbarianKing',
        'Archer Queen': 'archerQueen',
        'Grand Warden': 'grandWarden',
        'Royal Champion': 'royalChampion',
        'Minion Prince': 'minionPrince',
        'Dragon Duke': 'dragonDuke',
      };
      const maxKey = heroMaxLevelKeyByName[hero.name];
      const fromConfig = maxKey
        ? config_coc.maxLevel.heroes?.[maxKey]?.[`th${scPlayer.townHallLevel}`]
        : null;
      let hallMaxLevel = Number.isFinite(Number(fromConfig))
        ? Number(fromConfig)
        : (hero.hallMaxLevel ?? hero.maxLevel);
      if (hero.level == hallMaxLevel) {
        description += ` **${hero.level}/${hallMaxLevel}**`;
      } else {
        description += ` ${hero.level}/${hallMaxLevel}`;
      }
      description += ` `;

      if (Array.isArray(hero.equipment)) {
        hero.equipment.forEach((equipment) => {
          const foundEquip = config_coc.heroEquipments.find(
            (equipment_config) => equipment_config.name == equipment.name,
          );
          let equipMaxLevel = 99;
          let emote = ':question:';
          if (foundEquip) {
            equipMaxLevel =
              equipment.maxLevel ??
              equipment.hallMaxLevel ??
              config_coc.maxLevel.heroEquipments[foundEquip.type][
                `th${scPlayer.townHallLevel}`
              ];
            emote = foundEquip.emote;
          } else {
            logUnknownEquipment(equipment.name, hero.name);
          }
          description += ` ${emote}`;
          if (equipment.level == equipMaxLevel) {
            description += ` **${equipment.level}/${equipMaxLevel}**`;
          } else {
            description += ` ${equipment.level}/${equipMaxLevel}`;
          }
          arrEqName.push(equipment.name);
        });
      }
      description += `\n`;
    }
  });
  //escription += `_E${numEpic}_\n`;

  if (hasHeroes == false) {
    description += '*No heroes*\n';
  }

  if (showAllEquipment == true) {
    const heroOrder = [
      'Barbarian King',
      'Archer Queen',
      'Grand Warden',
      'Royal Champion',
      'Minion Prince',
      'Dragon Duke',
    ];
    const equipmentsByHero = {};
    heroOrder.forEach((heroName) => {
      equipmentsByHero[heroName] = [];
    });

    const equipmentByName = new Map();
    const heroByEquipmentName = new Map();
    const addEquipment = (equipment) => {
      if (!equipment?.name) {
        return;
      }
      const existing = equipmentByName.get(equipment.name);
      if (!existing || equipment.level > existing.level) {
        equipmentByName.set(equipment.name, equipment);
      }
    };

    scPlayer.heroEquipment?.forEach(addEquipment);
    scPlayer.heroes?.forEach((hero) => {
      hero.equipment?.forEach((equipment) => {
        addEquipment(equipment);
        heroByEquipmentName.set(equipment.name, hero.name);
      });
    });

    equipmentByName.forEach((equipment) => {
      const foundEquipment = config_coc.heroEquipments.find(
        (equipment_config) => equipment_config.name == equipment.name,
      );
      let hallMaxLevel = 99;
      let emote = ':question:';
      let heroName = heroByEquipmentName.get(equipment.name) ?? 'Unknown';
      if (foundEquipment) {
        hallMaxLevel =
          equipment.maxLevel ??
          equipment.hallMaxLevel ??
          config_coc.maxLevel.heroEquipments[foundEquipment.type][
            `th${scPlayer.townHallLevel}`
          ];
        emote = foundEquipment.emote;
        heroName = foundEquipment.hero;
      } else {
        logUnknownEquipment(equipment.name, heroName);
      }

      if (!equipmentsByHero[heroName]) {
        equipmentsByHero[heroName] = [];
      }
      const levelText =
        equipment.level == hallMaxLevel
          ? `**${equipment.level}/${hallMaxLevel}**`
          : `${equipment.level}/${hallMaxLevel}`;
      equipmentsByHero[heroName].push(`${emote} ${levelText}`);
      hasHeroEquipments = true;
    });

    if (hasHeroEquipments == true) {
      description += '\n';
      description += '* **HERO EQUIPMENTS**\n';
      const renderOrder = [
        ...heroOrder,
        ...Object.keys(equipmentsByHero).filter(
          (heroName) => heroOrder.includes(heroName) == false,
        ),
      ];
      renderOrder.forEach((heroName) => {
        if (equipmentsByHero[heroName]?.length > 0) {
          const foundHero = config_coc.heroes.find(
            (hero_config) => hero_config.name == heroName,
          );
          const heroEmote = foundHero?.emote ?? `[${heroName}]`;
          description += `${heroEmote} ${equipmentsByHero[heroName].join(' ')}\n`;
        }
      });
    }
  }

  return description;
}
export { getAccInfoDescriptionHeroes };

async function getAccInfoDescriptionSuperTroops(scPlayer, formatLength) {
  let description = '';
  if (formatLength == 'long') {
    description += '\n';
    description += '* **SUPER TROOPS**\n';
  }

  const activeSuperTroops = scPlayer.superTroops.filter(
    (troop) => troop.isActive,
  );
  if (activeSuperTroops.length > 0) {
    description += activeSuperTroops.map((troop) => troop.name).join(' / ');
  } else {
    description += '*None*';
  }

  description += '\n';

  return description;
}
export { getAccInfoDescriptionSuperTroops };

const SQUAD_NAME_ALIASES = {
  'Dragon Squad': 'Dragons Squad',
  'Dragons Squad': 'Dragons Squad',
  'PEKKA Titan Squad': 'P.E.K.K.A Titan Squad',
  'P.E.K.K.A Titan Squad': 'P.E.K.K.A Titan Squad',
};

function resolveSquadConfigName(name) {
  return SQUAD_NAME_ALIASES[name] ?? name;
}

async function getAccInfoDescriptionSquads(scPlayer, formatLength) {
  let description = '';
  if (formatLength == 'long') {
    description += '\n';
    description += `* **SQUADS** ${config.emote.iconSquads}\n`;
  }

  const squadByName = new Map();
  const addSquad = (unit) => {
    if (!unit?.name || unit.village === 'builderBase') return;
    const configName = resolveSquadConfigName(unit.name);
    const item = config_coc.squads.find((s) => s.name === configName);
    if (!item) return;
    const existing = squadByName.get(configName);
    if (!existing || Number(unit.level) > Number(existing.level)) {
      squadByName.set(configName, {
        name: configName,
        level: Number(unit.level) || 0,
        maxLevel:
          item.maxLevel[`th${scPlayer.townHallLevel}`]
          ?? Number(unit.maxLevel)
          ?? 0,
      });
    }
  };
  scPlayer.homeTroops?.forEach(addSquad);
  scPlayer.troops?.forEach(addSquad);

  const ordered = (config_coc.squads ?? [])
    .map((s) => squadByName.get(s.name))
    .filter(Boolean);

  if (ordered.length === 0) {
    description += '*None*\n';
    return description;
  }

  description += ordered
    .map((s) => {
      const text = `${s.level}/${s.maxLevel}`;
      return s.level === s.maxLevel ? `**${text}**` : text;
    })
    .join(' · ');
  description += `\n`;
  return description;
}
export { getAccInfoDescriptionSquads };

function isLegendLeagueTierId(leagueTierId) {
  return (
    leagueTierId === config_coc.leagueId.legend
    || leagueTierId === config_coc.leagueId.legend2
    || leagueTierId === config_coc.leagueId.legend3
  );
}

function getRankedLeagueTierLabel(scPlayer) {
  const leagueTierId = scPlayer?.leagueTier?.id;
  if (leagueTierId === config_coc.leagueId.legend) {
    return 'Legend League I';
  }
  if (leagueTierId === config_coc.leagueId.legend2) {
    return 'Legend League II';
  }
  if (leagueTierId === config_coc.leagueId.legend3) {
    return 'Legend League III';
  }
  const leagueTierConfig = config_coc.leagueTiers.find(
    (tier) => tier.id === leagueTierId,
  );
  return leagueTierConfig?.name ?? scPlayer?.leagueTier?.name ?? 'Unknown League';
}
export { getRankedLeagueTierLabel };

async function getAccInfoDescriptionRankedBattles(
  scPlayer,
  mongoAcc,
  formatLength,
) {
  let description = '';
  if (formatLength == 'long') {
    description += '\n';
    description += '* **RANKED BATTLES**\n';
  }

  const leagueTierConfig = config_coc.leagueTiers.find(
    (tier) => tier.id === scPlayer.leagueTier.id,
  );
  const leagueEmote = leagueTierConfig?.emote ?? config.emote.legend;
  const nBattles = leagueTierConfig?.nBattles ?? 0;

  if (scPlayer.leagueTier.id == config_coc.leagueId.legend) {
    const trophiesStart = mongoAcc?.legend?.current?.trophies ?? 0;
    const attackWinsStart = mongoAcc?.attackWins ?? 0;
    const diffAattackWins = scPlayer.attackWins - attackWinsStart;
    let diffTrophies = scPlayer.trophies - trophiesStart;
    if (diffTrophies >= 0) {
      diffTrophies = `+${diffTrophies}`;
    }
    description += `:trophy: **${scPlayer.trophies}** [${diffTrophies}] ${config.emote.sword} **${diffAattackWins}**/${nBattles}`;
  } else {
    description += `:trophy: ${scPlayer.trophies} ${config.emote.sword} **${scPlayer.attackWins}**/${nBattles}`;
  }

  const leagueLabel = getRankedLeagueTierLabel(scPlayer);
  if (isLegendLeagueTierId(scPlayer.leagueTier.id)) {
    description += ` ${leagueEmote} **${leagueLabel}**`;
  } else {
    description += ` ${leagueEmote} ${leagueLabel}`;
  }

  description += `\n`;

  return description;
}
export { getAccInfoDescriptionRankedBattles };

async function getAccInfoDescriptionTrophies(scPlayer, mongoAcc, formatLength) {
  let description = '';
  if (formatLength == 'long') {
    description += '\n';
    if (scPlayer.leagueTier.id == config_coc.leagueId.legend) {
      description += '* **ATTACK WINS / DEFENSE WINS**\n';
    } else {
      description += '* **TROPHIES / ATTACK WINS / DEFENSE WINS**\n';
    }
  }
  let attackWinsStart = 0;
  let defenseWinsStart = 0;
  if (mongoAcc?.attackWins != null) {
    attackWinsStart = mongoAcc.attackWins;
  }
  if (mongoAcc?.defenseWins != null) {
    defenseWinsStart = mongoAcc.defenseWins;
  }

  let diffAattackWins = scPlayer.attackWins - attackWinsStart;
  let diffDefenseWins = scPlayer.defenseWins - defenseWinsStart;
  if (scPlayer.leagueTier.id == config_coc.leagueId.legend) {
    // Legend League
    if (formatLength == 'short') {
      description += `:trophy: ${scPlayer.trophies} `;
    }
    description += `${config.emote.sword} ${diffAattackWins} ${config.emote.shield} ${diffDefenseWins}`;
  } else {
    description += `:trophy: ${scPlayer.trophies} ${config.emote.sword} ${diffAattackWins} ${config.emote.shield} ${diffDefenseWins}`;
  }
  description += `\n`;

  return description;
}
export { getAccInfoDescriptionTrophies };

async function getAccInfoDescriptionAccData(mongoAcc, formatLength) {
  let description = '';

  if (formatLength == 'long') {
    description += `* **LEVELS SUMMARY**\n`;
  }

  description += createDescriptionLevels(
    config.emote.iconNormalTroops,
    mongoAcc.lvTroops.normal.level,
    mongoAcc.lvTroops.normal.maxLevel,
    'Nomal Troops',
  );
  description += createDescriptionLevels(
    config.emote.iconDarkTroops,
    mongoAcc.lvTroops.dark.level,
    mongoAcc.lvTroops.dark.maxLevel,
    'Dark Troops',
  );
  description += createDescriptionLevels(
    config.emote.iconNormalSpells,
    mongoAcc.lvSpells.normal.level,
    mongoAcc.lvSpells.normal.maxLevel,
    'Nomal Spells',
  );
  description += createDescriptionLevels(
    config.emote.iconDarkSpells,
    mongoAcc.lvSpells.dark.level,
    mongoAcc.lvSpells.dark.maxLevel,
    'Dark Spells',
  );
  description += createDescriptionLevels(
    config_coc.heroes[0].emote,
    mongoAcc.lvHeroes.level,
    mongoAcc.lvHeroes.maxLevel,
    'Heroes',
  );
  description += createDescriptionLevels(
    config_coc.heroEquipments[0].emote,
    mongoAcc.lvHeroEquipment.total.level,
    mongoAcc.lvHeroEquipment.total.maxLevel,
    'Hero Equipments',
  );
  description += createDescriptionLevels(
    config.emote.iconPets,
    mongoAcc.lvPets.level,
    mongoAcc.lvPets.maxLevel,
    'Pets',
  );
  description += createDescriptionLevels(
    config.emote.iconSieges,
    mongoAcc.lvSieges.level,
    mongoAcc.lvSieges.maxLevel,
    'Siege Machines',
  );
  description += createDescriptionLevels(
    config.emote.iconSquads,
    mongoAcc.lvSquads?.level ?? 0,
    mongoAcc.lvSquads?.maxLevel ?? 0,
    'Squads',
  );

  return description;
}
export { getAccInfoDescriptionAccData };

function createDescriptionLevels(emote, level, maxLevel, strItem) {
  let description = '';
  if (maxLevel == 0) {
    return '';
  }
  if (level == maxLevel) {
    description += `${emote} **${level}/${maxLevel}** :white_check_mark: - ${strItem}\n`;
  } else {
    // 941/945 → 99% など、四捨五入で 100% にならないよう切り捨て
    const rateGrowth = Math.floor((level / maxLevel) * 100);
    let emoteRate = '';
    if (rateGrowth >= 95) {
      emoteRate = ':green_circle:';
    } else if (rateGrowth >= 90) {
      emoteRate = ':yellow_circle:';
    } else if (rateGrowth >= 85) {
      emoteRate = ':orange_circle:';
    } else {
      emoteRate = ':red_circle:';
    }
    description += `${emote} ${level}/${maxLevel} ( ${emoteRate}*${rateGrowth}%* ) - ${strItem}\n`;
  }
  return description;
}

async function getAccInfoDescriptionJWC(mongoAcc) {
  let description = '';

  description += `* **TEAM FOR JWC ${config.emote.jwc}**\n`;
  description += `J1/J2 *S${config.season.j}*: ${(mongoAcc?.homeClanAbbr?.j?.trim().toUpperCase() || 'FREE') === 'FREE' ? '*FREE*' : `**${mongoAcc.homeClanAbbr.j.toUpperCase()}**`}\n`;
  description += `SWISS *S${config.season.swiss}*: ${(mongoAcc?.homeClanAbbr?.swiss?.trim().toUpperCase() || 'FREE') === 'FREE' ? '*FREE*' : `**${mongoAcc.homeClanAbbr.swiss.toUpperCase()}**`}\n`;
  description += `MIX *S${config.season.mix}*: ${(mongoAcc?.homeClanAbbr?.mix?.trim().toUpperCase() || 'FREE') === 'FREE' ? '*FREE*' : `**${mongoAcc.homeClanAbbr.mix.toUpperCase()}**`}\n`;
  description += `CUP *S${config.season.cup}*: ${(mongoAcc?.homeClanAbbr?.cup?.trim().toUpperCase() || 'FREE') === 'FREE' ? '*FREE*' : `**${mongoAcc.homeClanAbbr.cup.toUpperCase()}**`}\n`;
  description += `\n`;

  return description;
}
export { getAccInfoDescriptionJWC };

async function patchHeroEquipmentFromApi(clientCoc, playerTag, scPlayer) {
  if (!scPlayer?.heroes) {
    return;
  }
  const needsPatch = scPlayer.heroes.some(
    (hero) =>
      hero.village == 'home' &&
      !(Array.isArray(hero.equipment) && hero.equipment.length > 0),
  );
  if (!needsPatch || typeof clientCoc?.rest?.requestHandler?.request !== 'function') {
    return;
  }

  const response = await clientCoc.rest.requestHandler.request(
    `/players/${encodeURIComponent(playerTag)}`,
  );
  const rawHeroes = response?.body?.heroes;
  if (!Array.isArray(rawHeroes)) {
    return;
  }

  const equipmentByHeroName = new Map(
    rawHeroes.map((hero) => [hero.name, hero.equipment]),
  );
  scPlayer.heroes.forEach((hero) => {
    if (Array.isArray(hero.equipment) && hero.equipment.length > 0) {
      return;
    }
    const rawEquipment = equipmentByHeroName.get(hero.name);
    if (Array.isArray(rawEquipment) && rawEquipment.length > 0) {
      hero.equipment = rawEquipment;
    }
  });
}

async function scanAcc(clientCoc, playerTag) {
  let result = {};
  try {
    let scPlayer = await clientCoc.getPlayer(playerTag);
    await patchHeroEquipmentFromApi(clientCoc, playerTag, scPlayer);
    //console.dir(scPlayer);
    result.status = 'ok';
    result.scPlayer = scPlayer;
  } catch (error) {
    //console.error(error);
    result.status = error.reason;
    result.scPlayer = null;
  }

  return result;
}
export { scanAcc };

const EMBED_DESCRIPTION_MAX = 4096;
const EMBED_MESSAGE_TOTAL_MAX = 6000;
// 4096/6000 の上限ギリギリは避け、安全マージンを残す
const EMBED_DESCRIPTION_SAFE = 4000;
const MESSAGE_TOTAL_SAFE_RESERVE = 100;
const MATCHES_PER_EMBED = 8;
const MATCH_COUNT_SPLIT_THRESHOLD = 9;

function getWarInfoTexts(league, weekStr) {
  const footerText = `${config.footer} ${config.league[league]} S${config.season[league]}`;
  const title = `**WEEK ${weekStr}**`;
  return { footerText, title };
}

// 1マッチ分の description が単体で上限を超える例外時のみ、改行境界で機械的に分割
function hardSplitByNewline(text, maxLen) {
  const out = [];
  let rest = text;
  while (rest.length > maxLen) {
    const slice = rest.slice(0, maxLen);
    const lastNewline = slice.lastIndexOf('\n');
    const cut = lastNewline > 0 ? lastNewline + 1 : maxLen;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) {
    out.push(rest);
  }
  return out;
}

function packEmbedDescriptionParts(parts) {
  const filtered = parts.filter(Boolean);
  const embeds = [];
  let current = '';
  for (const part of filtered) {
    if (part.length > EMBED_DESCRIPTION_SAFE) {
      if (current) {
        embeds.push(current);
        current = '';
      }
      embeds.push(...hardSplitByNewline(part, EMBED_DESCRIPTION_SAFE));
      continue;
    }
    if (current && current.length + part.length > EMBED_DESCRIPTION_SAFE) {
      embeds.push(current);
      current = part;
    } else {
      current += part;
    }
  }
  if (current) {
    embeds.push(current);
  }
  return embeds;
}
export { packEmbedDescriptionParts };

function partsToEmbedDescriptions(parts) {
  const filtered = parts.filter(Boolean);
  if (filtered.length === 0) {
    return [];
  }

  // 9マッチ以上は8マッチごとに embed を分割
  if (filtered.length >= MATCH_COUNT_SPLIT_THRESHOLD) {
    const embeds = [];
    for (let i = 0; i < filtered.length; i += MATCHES_PER_EMBED) {
      const matchChunk = filtered.slice(i, i + MATCHES_PER_EMBED);
      const combined = matchChunk.join('');
      if (combined.length > EMBED_DESCRIPTION_SAFE) {
        embeds.push(...hardSplitByNewline(combined, EMBED_DESCRIPTION_SAFE));
      } else {
        embeds.push(combined);
      }
    }
    return embeds;
  }

  // 8マッチ以下は文字数ベースでまとめる（マッチ単位は途中で切らない）
  const embeds = [];
  let current = '';
  for (const part of filtered) {
    if (part.length > EMBED_DESCRIPTION_SAFE) {
      if (current) {
        embeds.push(current);
        current = '';
      }
      embeds.push(...hardSplitByNewline(part, EMBED_DESCRIPTION_SAFE));
      continue;
    }
    if (current && current.length + part.length > EMBED_DESCRIPTION_SAFE) {
      embeds.push(current);
      current = part;
    } else {
      current += part;
    }
  }
  if (current) {
    embeds.push(current);
  }
  return embeds;
}

// parts(=マッチ単位の完結した文字列) を欠落させずに
//   1) embed description にまとめる
//   2) さらに message (embed 合計 <= 6000) にまとめる
function splitWarDescriptionMessageGroups(parts, titleLen, footerLen) {
  const embeds = partsToEmbedDescriptions(parts);
  if (embeds.length === 0) {
    return [['_no matches_']];
  }

  // 2) embeds -> messages (title/footer 分を引いた安全枠で 6000 を超えないように)
  const messageLimit =
    EMBED_MESSAGE_TOTAL_MAX - titleLen - footerLen - MESSAGE_TOTAL_SAFE_RESERVE;
  const messages = [];
  let group = [];
  let groupLen = 0;
  for (const embedDesc of embeds) {
    if (group.length && groupLen + embedDesc.length > messageLimit) {
      messages.push(group);
      group = [embedDesc];
      groupLen = embedDesc.length;
    } else {
      group.push(embedDesc);
      groupLen += embedDesc.length;
    }
  }
  if (group.length) {
    messages.push(group);
  }

  return messages.length > 0 ? messages : [['_no matches_']];
}

function getEmbedTextLength(embed) {
  const data = embed.data ?? embed;
  return (
    (data.title?.length ?? 0) +
    (data.description?.length ?? 0) +
    (data.footer?.text?.length ?? 0) +
    (data.author?.name?.length ?? 0)
  );
}

function getEmbedsTextTotal(embeds) {
  return embeds.reduce((sum, embed) => sum + getEmbedTextLength(embed), 0);
}

function summarizeWarInfoEmbeds(embeds) {
  return embeds
    .map((embed, index) => {
      const data = embed.data ?? embed;
      const descriptionLen = data.description?.length ?? 0;
      const titleLen = data.title?.length ?? 0;
      const footerLen = data.footer?.text?.length ?? 0;
      return `#${index + 1}{desc:${descriptionLen},title:${titleLen},footer:${footerLen}}`;
    })
    .join(' ');
}

function buildWarInfoEmbedGroups(league, weekStr, messageGroups) {
  const { footerText, title } = getWarInfoTexts(league, weekStr);
  const lastGroupIndex = messageGroups.length - 1;

  return messageGroups.map((descriptionChunks, groupIndex) => {
    const isFirstGroup = groupIndex === 0;
    const isLastGroup = groupIndex === lastGroupIndex;

    return descriptionChunks.map((description, chunkIndex) => {
      const embed = new EmbedBuilder()
        .setColor(config.color[league])
        .setDescription(description);

      if (isFirstGroup && chunkIndex === 0) {
        embed.setTitle(title);
      }

      if (isLastGroup && chunkIndex === descriptionChunks.length - 1) {
        embed
          .setFooter({ text: footerText, iconURL: config.urlImage.jwc })
          .setTimestamp();
      }

      return embed;
    });
  });
}

async function getWarDescriptionParts(clientMongo, league, weekStr) {
  const query = {
    season: config.season[league],
    league: league,
    week: Number(weekStr),
  };
  const sort = { match: 1 };
  const myColl = clientMongo.db(config.mongo.nameDatabase).collection('wars');
  const cursor = myColl
    .find(query, { projection: fGetWars.WAR_SUMMARY_PROJECTION })
    .sort(sort);
  const dbValueWars = await cursor.toArray();
  await cursor.close();

  return fGetWars.createDescriptionsMulti(clientMongo, dbValueWars, league);
}

async function getWarInfoEmbedGroups(clientMongo, league, weekStr) {
  const parts = await getWarDescriptionParts(clientMongo, league, weekStr);
  const matchCount = parts.filter(Boolean).length;
  const { title, footerText } = getWarInfoTexts(league, weekStr);
  const messageGroups = splitWarDescriptionMessageGroups(
    parts,
    title.length,
    footerText.length,
  );
  const embedGroups = buildWarInfoEmbedGroups(league, weekStr, messageGroups);

  embedGroups.forEach((embeds, groupIndex) => {
    const total = getEmbedsTextTotal(embeds);
    if (total > EMBED_MESSAGE_TOTAL_MAX) {
      console.warn(
        `getWarInfoEmbedGroups: ${league}-w${weekStr} message #${groupIndex + 1} exceeds ${EMBED_MESSAGE_TOTAL_MAX} chars (${total})`,
      );
    }
  });

  return { embedGroups, matchCount };
}
export { getWarInfoEmbedGroups };

async function getWarInfoEmbeds(clientMongo, league, weekStr) {
  const { embedGroups } = await getWarInfoEmbedGroups(clientMongo, league, weekStr);
  return embedGroups.flat();
}
export { getWarInfoEmbeds };

function getWarInfoMessageIds(dbValueSch) {
  return [
    dbValueSch.message_id,
    ...(dbValueSch.overflow_message_ids ?? []),
  ].filter(Boolean);
}

async function deleteWarInfoMessages(client, league, dbValueSch) {
  const warInfoChannel = client.channels.cache.get(config.leagueCh[league]);
  if (!warInfoChannel) {
    return;
  }
  for (const messageId of getWarInfoMessageIds(dbValueSch)) {
    const message = await warInfoChannel.messages
      .fetch(messageId)
      .catch(() => null);
    if (message) {
      await message.delete().catch(() => {});
    }
  }
}

async function updateWarInfo(client, league, weekStr) {
  const { embedGroups, matchCount } = await getWarInfoEmbedGroups(
    client.clientMongo,
    league,
    weekStr,
  );
  const flatEmbeds = embedGroups.flat();

  const query = {
    season: config.season[league],
    league: league,
    week: Number(weekStr),
  };
  const dbValueSch = await client.clientMongo
    .db(config.mongo.nameDatabase)
    .collection('war_info')
    .findOne(query);

  if (dbValueSch != null) {
    const warInfoChannel = client.channels.cache.get(config.leagueCh[league]);
    if (!warInfoChannel) {
      console.error(`updateWarInfo: channel not found for league ${league}`);
      return;
    }

    const storedMessageIds = getWarInfoMessageIds(dbValueSch);
    const updatedMessageIds = [];

    try {
      for (let i = 0; i < embedGroups.length; i++) {
        const embeds = embedGroups[i];
        if (i < storedMessageIds.length) {
          const message = await warInfoChannel.messages.fetch(storedMessageIds[i]);
          await message.edit({ embeds });
          updatedMessageIds.push(storedMessageIds[i]);
        } else {
          const message = await warInfoChannel.send({ embeds });
          updatedMessageIds.push(message.id);
        }
      }

      for (let i = embedGroups.length; i < storedMessageIds.length; i++) {
        await deleteWarInfoMessages(client, league, {
          message_id: storedMessageIds[i],
        });
      }

      const listingUpdate = {
        message_id: updatedMessageIds[0],
        overflow_message_ids: updatedMessageIds.slice(1),
      };
      await client.clientMongo
        .db(config.mongo.nameDatabase)
        .collection('war_info')
        .updateOne(query, { $set: listingUpdate });

      const messageTotals = embedGroups
        .map((embeds) => getEmbedsTextTotal(embeds))
        .join('+');
      const lastDesc =
        flatEmbeds[flatEmbeds.length - 1]?.data?.description ?? '';
      const tail = lastDesc.slice(-80).replace(/\n/g, '\u23ce');
      console.log(
        `updateWarInfo: ${league}-w${weekStr} edited ${embedGroups.length} message(s), ${flatEmbeds.length} embed(s), matches:${matchCount}, total:${messageTotals} [${summarizeWarInfoEmbeds(flatEmbeds)}] tail:"${tail}"`,
      );
    } catch (error) {
      console.error(
        `updateWarInfo: failed to edit ${league}-w${weekStr} (${embedGroups.length} message(s), ${flatEmbeds.length} embed(s), matches:${matchCount} [${summarizeWarInfoEmbeds(flatEmbeds)}]):`,
        error.message,
      );
    }
  }

  return;
}
export { updateWarInfo, deleteWarInfoMessages };

async function updateRankingJwcAttack(client, league, lvTH) {
  const keyAttacks = 'attacks';
  const iAttackType = 'total';
  const query = {
    townHallLevel: lvTH,
    //[`league.${config.leagueM[league]}`]: league,
    [`stats.${league}.${keyAttacks}.${iAttackType}.nAttacks`]: { $gt: 0 },
    [`stats.${league}.season`]: config.season[league],
  };
  const sort = {
    [`stats.${league}.${keyAttacks}.${iAttackType}.nTriples`]: -1,
    [`stats.${league}.${keyAttacks}.${iAttackType}.nAttacks`]: 1,
    [`stats.${league}.${keyAttacks}.${iAttackType}.avrgDestruction`]: -1,
    [`stats.${league}.${keyAttacks}.${iAttackType}.avrgLeft`]: -1,
  };

  let nDisplay = 10;
  if (league == 'mix') {
    nDisplay = 5;
  }

  const description = await fRanking.getDescriptionRankingJwcAttack(
    client.clientMongo,
    league,
    query,
    sort,
    'entire',
    lvTH,
    nDisplay,
    true,
    'false',
    iAttackType,
  );
  const footerText = `${config.footer} ${config.league[league]} S${config.season[league]}`;

  const embed = new EmbedBuilder();
  embed.setTitle(`${config.emote.sword} **TOP ATTACKERS**`);
  embed.setDescription(description[0]);
  embed.setColor(config.color[league]);
  embed.setFooter({ text: footerText, iconURL: config.urlImage.jwc });
  embed.setTimestamp();

  const mongoSummaryRanking = await client.clientMongo
    .db(config.mongo.nameDatabase)
    .collection('ranking')
    .findOne({ name: 'summary' });

  if (mongoSummaryRanking) {
    let messageId = mongoSummaryRanking.channelId[league];
    if (league == 'mix') {
      messageId = mongoSummaryRanking.channelId[league]?.[`th${lvTH}`];
    }
    const channel = client.channels.cache.get(config.rankingCh[league]);
    if (channel && messageId) {
      try {
        const message = await channel.messages.fetch(messageId);
        if (message?.edit) {
          await message.edit({ embeds: [embed] });
        }
      } catch (e) {
        console.error(`updateRankingJwcAttack: failed to edit message (league=${league}, messageId=${messageId}):`, e.message);
      }
    }
  }

  return;
}
export { updateRankingJwcAttack };

async function getDescriptionWarInfo(clientMongo, league, weekStr) {
  const parts = await getWarDescriptionParts(clientMongo, league, weekStr);
  return parts.filter(Boolean).join('');
}
export { getDescriptionWarInfo };

async function updateStatusInfo(client, unixTime) {
  const embed = await getEmbedStatusInfo(client.clientMongo, true, unixTime);

  const message = await client.channels.cache
    .get(config.logch.status)
    .messages.fetch(config.messageId.status);
  if (message != null) {
    message.edit({ embeds: [embed] });
  }

  return;
}
export { updateStatusInfo };

async function getEmbedStatusInfo(clientMongo, isAdmin, unixTime) {
  const embed = new EmbedBuilder();
  embed.setTitle('**BOT STATUS**');
  embed.setColor(config.color.main);

  /*
  const myColl = clientMongo.db(config.mongo.nameDatabase).collection('config');
  var query = { name: 'weekNow' };
  var cursor = myColl.find(query);
  const mongoWeekNow = await cursor.toArray();
  await cursor.close();

  var query = { name: 'status' };
  var cursor = myColl.find(query);
  const mongoStatusNow = await cursor.toArray();
  await cursor.close();
  */

  let description = '';

  description += '* **Current Week**\n';
  description += await getDescriptionStatusInfo('j1');
  description += await getDescriptionStatusInfo('j2');
  description += await getDescriptionStatusInfo('swiss');
  description += await getDescriptionStatusInfo('mix');
  description += await getDescriptionStatusInfo('cup');

  description += '\n';
  description += '* **Last Update**\n';
  if (isAdmin == true) {
    description += `<t:${unixTime}:f> (<t:${unixTime}:R>)\n`;
  } else {
    description += `<#${config.logch.status}>\n`;
    embed.setTimestamp();
  }
  embed.setDescription(description);

  const footerText = `${config.footer}`;
  embed.setFooter({ text: footerText, iconURL: config.urlImage.jwc });

  return embed;
}
export { getEmbedStatusInfo };

async function getDescriptionStatusInfo(league) {
  let description = '';

  description += `${config.league[league]}: **Week ${getWeekNowFromCache(league)}**`;
  if (config.cronWarStatus[league] == 'on') {
    description += ' :green_circle: _active_';
  }
  description += '\n';

  return description;
}

async function updateStatusInfoLegend(client, seasonData) {
  const embed = await getEmbedStatusInfoLegend(client, seasonData);

  const message = await client.channels.cache
    .get(config.logch.status)
    .messages.fetch(config.messageId.statusLegend);
  if (message != null) {
    message.edit({ embeds: [embed] });
  }

  return;
}
export { updateStatusInfoLegend };

async function getEmbedStatusInfoLegend(client, seasonData) {
  const embed = new EmbedBuilder();
  embed.setTitle('**BOT STATUS [LEGEND]**');
  embed.setColor(config.color.legend);

  let description = '';

  description += '* **Start**\n';
  const unixTimeSeasonStart = Math.floor(
    new Date(seasonData.seasonStart) / 1000,
  );
  description += `<t:${unixTimeSeasonStart}:f> (<t:${unixTimeSeasonStart}:R>)\n`;

  description += '* **End**\n';
  const unixTimeSeasonEnd = Math.floor(new Date(seasonData.seasonEnd) / 1000);
  description += `<t:${unixTimeSeasonEnd}:f> (<t:${unixTimeSeasonEnd}:R>)\n`;

  description += '* **Current Day**\n';
  description += `Day ${seasonData.daysNow}\n`;

  description += '* **Days Remaining**\n';
  description += `${formatLegendDaysRemaining(seasonData.daysEnd)}\n`;

  description += '\n';
  description += '* **Last Update**\n';
  const unixTime = Math.floor(Date.now() / 1000);
  description += `<t:${unixTime}:f> (<t:${unixTime}:R>)\n`;

  embed.setDescription(description);

  const footerText = `SEASON ${seasonData.seasonId}`;
  embed.setFooter({ text: footerText, iconURL: config.urlImage.legend });

  // Write status information to MongoDB
  try {
    const statusData = {
      seasonId: seasonData.seasonId,
      seasonStart: seasonData.seasonStart,
      seasonEnd: seasonData.seasonEnd,
      unixTimeSeasonStart: unixTimeSeasonStart,
      unixTimeSeasonEnd: unixTimeSeasonEnd,
      currentDay: seasonData.daysNow,
      daysRemaining: seasonData.daysEnd,
      lastUpdate: new Date(),
      unixTimeLastUpdate: unixTime,
      timestamp: Date.now(),
    };

    await client.clientMongo
      .db('jwc')
      .collection('config')
      .updateOne({ name: 'rankedBattlesSeason' }, { $set: statusData });
  } catch (error) {
    console.error('Error writing status info to MongoDB:', error);
  }

  return embed;
}
export { getEmbedStatusInfoLegend };

async function setDescriptionClanList(client, iLeague, season) {
  let return_arr = ['', '', '', '', ''];

  const query = {
    league: iLeague,
    [`status.${seasonToString(season)}`]: { $in: ['true', 'question'] },
  };
  const projection = {
    _id: 0,
    division: 1,
    clan_abbr: 1,
    clan_name: 1,
    clan_tag: 1,
    team_name: 1,
    status: 1,
  };
  const sort = { clan_abbr: 1 };
  const options = { projection: projection, sort: sort };
  const myColl = client.clientMongo.db('jwc').collection('clans');
  const cursor = myColl.find(query, options);
  let clans = await cursor.toArray();
  await cursor.close();

  await Promise.all(
    clans.map(async (clan, index) => {
      if (index < 12) {
        return_arr[0] += setDescriptionClanListOne(
          iLeague,
          index,
          season,
          clan,
        );
      } else if (index < 24) {
        return_arr[1] += setDescriptionClanListOne(
          iLeague,
          index,
          season,
          clan,
        );
      } else if (index < 36) {
        return_arr[2] += setDescriptionClanListOne(
          iLeague,
          index,
          season,
          clan,
        );
      } else if (index < 48) {
        return_arr[3] += setDescriptionClanListOne(
          iLeague,
          index,
          season,
          clan,
        );
      } else if (index < 60) {
        return_arr[4] += setDescriptionClanListOne(
          iLeague,
          index,
          season,
          clan,
        );
      }
    }),
  );

  return return_arr;
}
export { setDescriptionClanList };

function setDescriptionClanListOne(iLeague, index, season, clan) {
  let status = clan.status[`${seasonToString(season)}`];
  let clanLink =
    clan.clan_tag !== null
      ? 'https://link.clashofclans.com/?action=OpenClanProfile&tag=' +
        clan.clan_tag.replace('#', '')
      : null;

  let return_str = '';

  let statusEmote = '';
  if (clan.clan_tag == 'non-registered') {
    statusEmote = ':exclamation:';
  } else if (status == 'true') {
    statusEmote = ':white_check_mark:';
  } else if (status == false) {
    statusEmote = ':x:';
  } else {
    statusEmote = ':question:';
  }

  return_str += `${index + 1}. **${clan.clan_abbr.toUpperCase()} | ${clan.team_name}** ${statusEmote}\n`;
  const clanStr =
    clan.clan_tag !== null
      ? `[__**${clan.clan_tag}**__](${clanLink}) ${clan.clan_name}\n`
      : ':question:\n';
  return_str += clanStr;

  if (
    clan.division != null &&
    clan.division != '' &&
    clan.division != 'NO DIVISION'
  ) {
    return_str += `*${clan.division.toUpperCase()}*\n`;
  }
  let clanAbbrRoster = clan.clan_abbr.toUpperCase().replace('-', '_');
  if (iLeague == 'j1' || iLeague == 'j2') {
    clanAbbrRoster = 'J_' + clanAbbrRoster;
  }
  return return_str;
}

async function getDescriptionNego(
  league,
  week,
  teamNameA,
  teamNameB,
  matchName,
) {
  let objReturn = {};

  let myContent = '';
  let myDescription = '';

  let options = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  };

  myContent += `* 交渉はこちらのチャンネル内でのみお願いします。\n`;
  myContent += `* 日程と、どちらから申請するかを決めてください。\n`;
  myContent += `* 交渉結果は </rep deal_war:1229035726549680191> コマンドで報告してください。 <#1123531433475063818>\n`;
  myContent += `* 下記の基準日から変更する場合は、必ず基準期間内に __マッチング__ するようご注意ください。\n`;
  if (league == 'cup' || league == 'j1' || league == 'j2') {
    myContent += `* 対戦時間は **${schedule.timeBattle[league]} 時間** で変更は不可とします。\n`;
  }

  myDescription += `**${teamNameA}** :vs: **${teamNameB}**\n`;
  myDescription += `\n`;

  if (league == 'swiss' || league == 'mix' || league == 'cup') {
    myDescription += `対戦人数（固定）： `;
  } else {
    myDescription += `対戦人数（増加可）： `;
  }

  if (league == 'mix') {
    config.lvTHmix.forEach((lvTH, index) => {
      myDescription += `**${config.bd['mix'][`th${lvTH}`]}** ${config.emote.thn[lvTH]}`;
      if (index == config.lvTHmix.length - 1) {
        myDescription += `\n`;
      } else {
        myDescription += ` / `;
      }
    });
  } else {
    if (league == 'j1j2') {
      league = 'j2';
    }
    let bd = config.bd[league];
    myDescription += `**${bd}** ${config.emote.thn[config.lvTH]}\n`;
  }

  myDescription += `攻撃回数： **${config.nHit[league]}** 回\n`;
  myDescription += `対戦モード： **${config.mode[league]}**:fire:\n`;
  myDescription += `\n`;
  const weekKey = `w${week}`;
  const dateDef =
    league == 'cup' ? schedule.dateDefCup : schedule.dateDef[league];
  myDescription += `基準日：\n`;
  myDescription += `:calendar: ${dateDef.day[weekKey].toLocaleDateString('ja-JP', options)}\n`;
  myDescription += `:alarm_clock: ${league == 'cup' ? dateDef.time[weekKey] : '11:00'} ポチ\n`;
  myDescription += `:hourglass_flowing_sand: ${schedule.timePrep[league]} 時間 / :crossed_swords: ${schedule.timeBattle[league]} 時間\n`;
  myDescription += `\n`;
  myDescription += `基準期間：\n`;
  myDescription += `${dateDef.start[weekKey].toLocaleDateString('ja-JP', options)} ～ `;
  myDescription += `${dateDef.end[weekKey].toLocaleDateString('ja-JP', options)}\n`;

  objReturn.content = myContent;
  objReturn.description = myDescription;

  return objReturn;
}
export { getDescriptionNego };

async function sendClanInfo(interaction, client, clanAbbr) {
  const nameCollection = 'clans';
  const query = { clan_abbr: clanAbbr };
  const options = {};
  const myColl = client.clientMongo
    .db(config.mongo.nameDatabase)
    .collection(nameCollection);
  const mongoClan = await myColl.findOne(query, options);

  if (!mongoClan) {
    await interaction.followUp({
      content: `:exclamation: *Team "${clanAbbr.toUpperCase()}" not found in database.*`,
      ephemeral: true,
    });
    return;
  }

  let clanLink = '';
  if (mongoClan.clan_tag) {
    clanLink =
      'https://link.clashofclans.com/?action=OpenClanProfile&tag=' +
      mongoClan.clan_tag.slice(1);
  }

  let myTitle = clanAbbr.toUpperCase();
  if (mongoClan.team_name) {
    myTitle += ` | ${mongoClan.team_name}`;
  } else {
    myTitle += ` | NO TEAM NAME`;
  }

  let myDescription = '';

  myDescription += '### LEAGUE';
  myDescription += `\n`;
  myDescription += config.leaguePlusEmote[mongoClan.league];
  if (
    mongoClan.division != null &&
    mongoClan.division != '' &&
    mongoClan.division != 'NO DIVISION'
  ) {
    myDescription += ` - *${mongoClan.division.toUpperCase()}*`;
  }
  myDescription += `\n\n`;

  myDescription += '### STATUS';
  myDescription += `\n`;
  const leagueForStatus = mongoClan.league;
  const seasonNumNext = config.seasonNext[leagueForStatus];
  const seasonNumCurr = config.season[leagueForStatus];
  const statusEmoteFor = (raw) => {
    if (raw === 'true' || raw === true) {
      return ':white_check_mark:';
    }
    if (raw === 'false' || raw === false) {
      return ':x:';
    }
    return ':question:';
  };
  const statusRows = [];
  const keyNext = seasonToString(seasonNumNext);
  const keyCurr = seasonToString(seasonNumCurr);
  if (mongoClan.status && Object.prototype.hasOwnProperty.call(mongoClan.status, keyNext)) {
    statusRows.push({
      n: seasonNumNext,
      emote: statusEmoteFor(mongoClan.status[keyNext]),
    });
  }
  if (
    mongoClan.status &&
    keyCurr !== keyNext &&
    Object.prototype.hasOwnProperty.call(mongoClan.status, keyCurr)
  ) {
    statusRows.push({
      n: seasonNumCurr,
      emote: statusEmoteFor(mongoClan.status[keyCurr]),
    });
  }
  statusRows.sort((a, b) => b.n - a.n);
  if (statusRows.length === 0) {
    myDescription += ` :question: SEASON ${seasonNumNext}`;
    myDescription += `\n\n`;
  } else {
    for (const row of statusRows) {
      myDescription += ` ${row.emote} SEASON ${row.n}`;
      myDescription += `\n`;
    }
    myDescription += `\n`;
  }

  myDescription += '### REPS';
  myDescription += `\n`;
  if (!mongoClan.rep_1st) {
    myDescription += `:one: :question:\n`;
    myDescription += `:two: :question:\n`;
  } else if (!mongoClan.rep_2nd) {
    if (mongoClan.rep_1st.id == null) {
      myDescription += `:one: *${mongoClan.rep_1st}*\n`;
    } else {
      let username1 = mongoClan.rep_1st.username;
      if (username1.includes('__')) {
        username1 = username1.replace(/__/g, '\\__');
      }
      myDescription += `:one: ${username1} <@!${mongoClan.rep_1st.id}>\n`;
    }
    if (mongoClan.league != 'cup') {
      myDescription += `:two: :question:\n`;
    }
  } else {
    if (mongoClan.rep_1st.id == null) {
      myDescription += `:one: *${mongoClan.rep_1st}*\n`;
    } else {
      let username1 = mongoClan.rep_1st.username;
      if (username1.includes('__')) {
        username1 = username1.replace(/__/g, '\\__');
      }
      myDescription += `:one: ${username1} <@!${mongoClan.rep_1st.id}>\n`;
    }
    if (mongoClan.rep_2nd.id == null) {
      myDescription += `:two: *${mongoClan.rep_2nd}*\n\n`;
    } else {
      let username2 = mongoClan.rep_2nd.username;
      if (username2.includes('__')) {
        username2 = username2.replace(/__/g, '\\__');
      }
      myDescription += `:two: ${username2} <@!${mongoClan.rep_2nd.id}>\n\n`;
    }
    if (mongoClan.rep_3rd != null) {
      if (mongoClan.rep_3rd.id == null) {
        myDescription += ``;
      } else {
        let username3 = mongoClan.rep_3rd.username;
        if (username3.includes('__')) {
          username3 = username3.replace(/__/g, '\\__');
        }
        myDescription += `:three: ${username3} <@!${mongoClan.rep_3rd.id}>\n\n`;
      }
    }
  }

  myDescription += '### CLAN';
  myDescription += `\n`;
  if (mongoClan.clan_tag) {
    let apiClan = await client.clientCoc.getClan(mongoClan.clan_tag);
    if (apiClan.isWarLogPublic == true) {
      myDescription += `[__**${mongoClan.clan_tag}**__](${clanLink}) :ballot_box_with_check:\n`;
    } else {
      myDescription += `[__**${mongoClan.clan_tag}**__](${clanLink}) :x: *War Log is NOT Public*\n`;
    }
    myDescription += `${mongoClan.clan_name}\n`;
  } else {
    myDescription += `:exclamation: *clan is not registered*\n`;
  }
  myDescription += `\n`;

  myDescription += '### ROSTER';
  myDescription += `\n`;
  try {
    const { players, accounts } = await getTeamInfo(
      client,
      mongoClan.league,
      mongoClan.clan_abbr,
    );
    myDescription += `*${players} players, ${accounts} accounts*\n`;
    myDescription += `${config.emote.discord} </info roster team:1225810453918253116>\n`;
    myDescription += `${config.emote.discord} </rep my_roster:1229035726549680191> [for reps]\n`;
    myDescription += `\n`;
  } catch (error) {
    console.error(error.message);
    myDescription += '*no account registered*\n';
    myDescription += `\n`;
  }

  if (mongoClan.rep_channel != null) {
    myDescription += '### TEAM CHANNEL [REP SERVER]';
    myDescription += `\n`;
    myDescription += `<#${mongoClan.rep_channel}>\n`;
    myDescription += `\n`;
  }

  myDescription += '### TEAM CHANNEL [LOCAL SERVER]';
  myDescription += `\n`;
  if (mongoClan.log) {
    myDescription += `* Main: `;
    if (mongoClan.log.main.switch == 'on') {
      myDescription += `<#${mongoClan.log.main.channel_id}>\n`;
    } else {
      myDescription += `off\n`;
    }

    myDescription += `* Deal: `;
    if (mongoClan.log.deal.switch == 'on') {
      myDescription += `<#${mongoClan.log.deal.channel_id}>\n`;
    } else {
      myDescription += `off\n`;
    }

    myDescription += `* Start: `;
    if (mongoClan.log.start.switch == 'on') {
      myDescription += `<#${mongoClan.log.start.channel_id}>\n`;
    } else {
      myDescription += `off\n`;
    }

    myDescription += `* Attacks & Defenses: `;
    if (mongoClan.log.att_def.switch == 'on') {
      myDescription += `<#${mongoClan.log.att_def.channel_id}>\n`;
    } else {
      myDescription += `off\n`;
    }

    myDescription += `* End: `;
    if (mongoClan.log.end.switch == 'on') {
      myDescription += `<#${mongoClan.log.end.channel_id}>\n`;
    } else {
      myDescription += `off\n`;
    }
  }
  myDescription += `${config.emote.discord} </rep edit my_channel:1229035726549680191> [for reps]\n`;

  const logo = fTeamLogo.createTeamLogoEmbedAsset(mongoClan);
  let embed = new EmbedBuilder()
    .setTitle(myTitle)
    .setDescription(myDescription)
    .setColor(config.color.main)
    .setThumbnail(logo.url)
    .setFooter({ text: config.footer, iconURL: config.urlImage.jwc });

  await interaction.followUp(fTeamLogo.withTeamLogo({ embeds: [embed] }, logo));
}
export { sendClanInfo };

async function getTeamInfo(client, league, teamAbbr) {
  const teamList = await client.clientMongo
    .db('jwc')
    .collection('config')
    .findOne({ _id: 'teamList' });

  const team = teamList[league].find((team) => team.team_abbr === teamAbbr);

  if (!team) {
    throw new Error(
      `Team with abbreviation ${teamAbbr.toUpperCase()} has no account registered in ${config.league[league]} league`,
    );
  }

  return {
    players: team.players,
    accounts: team.accounts,
  };
}

async function editRoleMain(interaction, user, action, league, flagReturn) {
  // 小数のseasonに対応するため、文字列として処理
  const seasonValue = config.seasonNext[league];
  const seasonStr = seasonToString(seasonValue);
  const seasonRoles = config.roleId.repsServer[seasonStr];
  const roleIdAll = seasonRoles?.all;
  const roleIdLeague = seasonRoles?.[league];
  const roleIdJ1 = config.roleId.repsServer[seasonStr].j1;
  const roleIdJ2 = config.roleId.repsServer[seasonStr].j2;
  const roleIdS = config.roleId.repsServer[seasonStr].swiss;
  const roleIdM = config.roleId.repsServer[seasonStr].mix;
  const roleIdC = config.roleId.repsServer[seasonStr]?.cup;
  const arrRolesAll = [roleIdJ1, roleIdJ2, roleIdS, roleIdM];

  if (action == 'add') {
    if (
      roleIdLeague != null &&
      !interaction.guild.members.cache
        .get(user.id)
        ._roles.includes(roleIdLeague)
    ) {
      await editRole(interaction, user, roleIdLeague, action, flagReturn);
    }
    if (
      roleIdAll != null &&
      !interaction.guild.members.cache.get(user.id)._roles.includes(roleIdAll)
    ) {
      await editRole(interaction, user, roleIdAll, action, flagReturn);
    }
  } else if (action == 'remove') {
    if (roleIdLeague != null) {
      await editRole(interaction, user, roleIdLeague, action, flagReturn);
    }
    if (
      !interaction.guild.members.cache.get(user.id)._roles.includes(roleIdJ1)
    ) {
      if (
        !interaction.guild.members.cache.get(user.id)._roles.includes(roleIdJ2)
      ) {
        if (
          !interaction.guild.members.cache.get(user.id)._roles.includes(roleIdM)
        ) {
          if (
            !interaction.guild.members.cache
              .get(user.id)
              ._roles.includes(roleIdS)
          ) {
            if (
              roleIdC == null ||
              !interaction.guild.members.cache.get(user.id)._roles.includes(roleIdC)
            ) {
              if (roleIdAll != null) {
                await editRole(interaction, user, roleIdAll, action, flagReturn);
              }
            }
          }
        }
      }
    }
  }
}
export { editRoleMain };

async function editRole(interaction, user, roleId, action, flagReturn) {
  let title = ``;
  let description = ``;

  if (action == 'add' && flagReturn == 1) {
    if (interaction.guild.members.cache.get(user.id)._roles.includes(roleId)) {
      title = `*ERROR*`;
      description = `<@!${user.id}>\n`;
      description += `already has the role, <@&${roleId}>\n`;
      followUpEmbed(interaction, title, description);
      return;
    }
  }

  const obj = { user: user, role: roleId };
  if (action == 'add') {
    title = `:white_check_mark: *ROLE ADDED*`;
    await interaction.guild.members.addRole(obj);
  } else if (action == 'remove') {
    title = `*ROLE REMOVED*`;
    //console.dir(user);
    await interaction.guild.members.removeRole(obj);
  }

  description = `<@&${roleId}>\n`;
  description += `<@!${user.id}>\n`;

  let embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(config.color.main)
    .setFooter({ text: config.footer, iconURL: config.urlImage.jwc });
  await interaction.followUp({ embeds: [embed] });

  return;
}
export { editRole };

function detectTownHallLevel(league, lvTownHall) {
  if (
    league == 'j1' ||
    league == 'j2' ||
    league == 'swiss' ||
    league == 'cup'
  ) {
    if (lvTownHall == config.lvTH) {
      return true;
    }
  } else if (league == 'mix') {
    /*if (config.lvTHmix.includes(lvTownHall)) {
      return true;
    };*/
    if (
      config.rangeLvTH.min <= lvTownHall &&
      lvTownHall <= config.rangeLvTH.max
    ) {
      return true;
    }
  }
  return false;
}
export { detectTownHallLevel };

//スラッシュコマンドの実行ログをログチャンネルに出力
async function logInteraction(interaction, client) {
  try {
    if (interaction.user.id != config.yamaId) {
      const log = new EmbedBuilder()
        .setTitle('**INTERACTION LOG**')
        .setColor(config.color.main)
        .setTimestamp()
        .setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
        .addFields(
          {
            name: 'COMMAND',
            value: '```\n' + interaction.toString() + '\n```',
          },
          {
            name: 'USER',
            value: `${interaction.user.tag}\n<@!${interaction.user.id}>`,
            inline: false,
          },
          {
            name: 'SERVER',
            value: `${interaction.guild?.name ?? 'DM'}`,
            inline: false,
          },
        );
      //.setFooter({ text: String(interaction.id) });
      let channelName = interaction.channel?.name ?? 'undefiend';
      let channelId = interaction.channel?.id ?? 'DM';
      if (channelId != 'DM') {
        log.addFields({
          name: 'CHANNEL',
          value: `${channelName} <#${channelId}>\n`,
          inline: false,
        });
      }
      client.channels.cache.get(config.logch.command).send({ embeds: [log] });
    }
  } catch (error) {
    console.error(error);
  }
}
export { logInteraction };

// 関数：文字列にtime stampを追加
function plusTime(myString) {
  let return_str;
  return_str = `[${timeToJST(Date.now(), true)}] ` + myString;
  return return_str;
}
export { plusTime };

// JSTタイムスタンプから日付
function timeToJST(timestamp, format = false) {
  const dt = timeToJSTTimestamp(timestamp);
  const year = dt.getFullYear();
  const month = dt.getMonth() + 1;
  const date = dt.getDate();
  const hour = dt.getHours();
  const minute = dt.getMinutes();
  const second = dt.getSeconds();

  let return_str;
  if (format == true) {
    return_str = `${year}/${month}/${date} ${hour}:${minute}:${second}`;
  } else {
    return_str = {
      year: year,
      month: month,
      date: date,
      hour: hour,
      minute: minute,
      second: second,
    };
  }
  return return_str;
}
export { timeToJST };

// タイムスタンプをJSTタイムスタンプに変換
function timeToJSTTimestamp(timestamp) {
  var dt = new Date(); // Date オブジェクトを作成
  var tz = dt.getTimezoneOffset(); // サーバーで設定されているタイムゾーンの世界標準時からの時差（分）
  tz = (tz + 540) * 60 * 1000; // 日本時間との時差(9時間=540分)を計算し、ミリ秒単位に変換

  dt = new Date(timestamp + tz); // 時差を調整した上でタイムスタンプ値を Date オブジェクトに変換
  return dt;
}
export { timeToJSTTimestamp };

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
export { sleep };

function isThrottleError(error) {
  return error?.reason === 'requestThrottled' || error?.status === 429;
}
export { isThrottleError };

async function retryOnThrottle(fn, options = {}) {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const maxDelayMs = options.maxDelayMs ?? 60_000;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!isThrottleError(error) || attempt === maxRetries) {
        throw error;
      }
      const maxAge = Number(error?.maxAge);
      const delayMs = Math.min(
        maxDelayMs,
        Number.isFinite(maxAge) && maxAge > 0
          ? maxAge
          : baseDelayMs * 2 ** attempt,
      );
      await sleep(delayMs);
    }
  }
}
export { retryOnThrottle };

// 小数のseasonを文字列に変換する関数（ピリオドをアンダースコアに変換）
function seasonToString(seasonValue) {
  return Number.isInteger(seasonValue)
    ? `s${seasonValue}`
    : `s${String(seasonValue).replace('.', '_')}`;
}
export { seasonToString };

/**
 * Legend / ランク戦の「1日」境界にスナップする。
 *
 * - Legend I: JST 14:00 切替 (= UTC 05:00)
 * - Legend I 以外: JST 02:00 切替 (= UTC 17:00)
 */
function snapToSeasonDayStartMs(timestampMs, boundaryUtcHour = 17) {
  const d = new Date(timestampMs);
  let boundaryMs = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    boundaryUtcHour,
    0,
    0,
    0,
  );
  if (timestampMs < boundaryMs) {
    boundaryMs -= 24 * 60 * 60 * 1000;
  }
  return boundaryMs;
}

/** 互換: 既存コード用（デフォルトは JST 02:00 切替） */
function snapToRankedBattleDayStartMs(timestampMs) {
  return snapToSeasonDayStartMs(timestampMs, 17);
}

/**
 * `daysNow`/`daysEnd` を計算する。
 *
 * 第3引数は互換のため柔軟に解釈する:
 * - number: boundaryUtcHour として扱う
 * - object: { boundaryUtcHour }
 * - other (e.g. boolean): 無視してデフォルト境界を使う
 */
function calculateSeasonValues(client, now = new Date(), opts = undefined) {
  const season = client.utilCoc.getSeason();
  const seasonEnd = season.endTime;
  const seasonId = season.seasonId;

  const tournamentWindow = client.utilCoc.getTournamentWindow();

  const boundaryUtcHour =
    typeof opts === 'number'
      ? opts
      : (opts && typeof opts === 'object' && typeof opts.boundaryUtcHour === 'number'
        ? opts.boundaryUtcHour
        : 17);

  const MS = 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const seasonDayStartMs = snapToSeasonDayStartMs(season.startTime.getTime(), boundaryUtcHour);
  const nowDayStartMs = snapToSeasonDayStartMs(nowMs, boundaryUtcHour);
  const seasonEndDayStartMs = snapToSeasonDayStartMs(seasonEnd.getTime(), boundaryUtcHour);

  // clashofclans.js の season.startTime は UTC 05:00 等のことがある。
  // 境界はリーグ別に bot 側で統一して扱う。
  const seasonStart = new Date(seasonDayStartMs);

  const daysNow = Math.max(
    1,
    Math.floor((nowDayStartMs - seasonDayStartMs) / MS) + 1,
  );
  const daysEnd = Math.max(
    0,
    Math.floor((seasonEndDayStartMs - nowDayStartMs) / MS),
  );

  return {
    seasonStart,
    seasonEnd,
    seasonId,
    daysNow,
    daysEnd,
    tournamentWindow,
    dayBoundaryUtcHour: boundaryUtcHour,
  };
}
export { calculateSeasonValues };
export { snapToRankedBattleDayStartMs };

/**
 * Legend 残り日数の表示テキスト。
 * @param {'plain'|'toGo'|'footer'} style
 */
function formatLegendDaysRemaining(daysEnd, style = 'plain') {
  const n = Number(daysEnd);
  if (!Number.isFinite(n) || n < 0) {
    return style === 'footer' ? 'N/A' : 'N/A';
  }
  if (n === 1) {
    if (style === 'toGo') return '24 hours to go';
    if (style === 'footer') return '24 HOURS TO GO';
    return '24 hours';
  }
  if (style === 'toGo') return `${n} days to go`;
  if (style === 'footer') return `${n} DAYS TO GO`;
  return n === 0 ? '0 days' : `${n} days`;
}
export { formatLegendDaysRemaining };