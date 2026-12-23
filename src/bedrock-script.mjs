// Etheirys World Explorer (Bedrock) — Native Custom Dimension & Gateway Script Engine generator
// Emits BP/scripts/main.js targeting Bedrock 26.x (@minecraft/server beta).

const RUNTIME_ENGINE = `
function ensureObjective(id) {
  let obj = world.scoreboard.getObjective(id);
  if (!obj) {
    try {
      obj = world.scoreboard.addObjective(id, id);
    } catch {
      obj = world.scoreboard.getObjective(id);
    }
  }
  return obj;
}

function getScore(objectiveId, participant, fallback = 0) {
  try {
    const obj = world.scoreboard.getObjective(objectiveId);
    if (!obj) return fallback;
    const score = obj.getScore(participant);
    return typeof score === "number" ? score : fallback;
  } catch {
    return fallback;
  }
}

function setScore(objectiveId, participant, value) {
  try {
    const obj = ensureObjective(objectiveId);
    if (obj) obj.setScore(participant, value);
  } catch {
    // ignore if scoreboard is not ready yet
  }
}

function resolvePlayer(sourceEntity) {
  if (sourceEntity && sourceEntity.typeId === "minecraft:player") return sourceEntity;
  const players = world.getAllPlayers();
  return players.length > 0 ? players[0] : null;
}

function safeResolveDimension(dimId, player) {
  try {
    return world.getDimension(dimId);
  } catch (err) {
    if (player) {
      player.sendMessage(
        "§c[Etheirys] Could not access native dimension '" +
          dimId +
          "'. Enable \\"Beta APIs\\" in World Settings -> Experiments on Bedrock 26.x and make sure the Etheirys Behavior Pack is active. (§7" +
          String(err) +
          "§c)"
      );
    }
    return null;
  }
}

function stampSafetyPlatform(dimension, x, y, z) {
  try {
    const stone = BlockPermutation.resolve("minecraft:stone");
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        dimension.getBlock({ x: x + dx, y: y - 1, z: z + dz })?.setPermutation(stone);
      }
    }
  } catch {
    // Chunks may still be loading; the ticking area + build function will stamp the full pad.
  }
}

async function createTempTickingArea(areaId, dimension, x, y, z, dimMeta) {
  const minY = dimMeta ? dimMeta.min_y : -64;
  const maxY = dimMeta ? dimMeta.max_y : 319;
  try {
    if (world.tickingAreaManager && typeof world.tickingAreaManager.createTickingArea === "function") {
      await world.tickingAreaManager.createTickingArea(areaId, {
        dimension,
        from: { x: x - 24, y: Math.max(minY, y - 16), z: z - 24 },
        to: { x: x + 24, y: Math.min(maxY, y + 24), z: z + 24 },
      });
      return true;
    }
  } catch {
    // Fall back gracefully if ticking area already exists or API differs.
  }
  return false;
}

function removeTempTickingArea(areaId) {
  try {
    if (world.tickingAreaManager && typeof world.tickingAreaManager.removeTickingArea === "function") {
      world.tickingAreaManager.removeTickingArea(areaId);
    }
  } catch {
    // ignore cleanup errors
  }
}

async function travelToDestination(player, dest, opts = {}) {
  const targetDimId = dest.runtimeDim || "minecraft:overworld";
  const dimMeta = DIMENSIONS[targetDimId] || { name: targetDimId, custom: false, min_y: -64, max_y: 319 };
  const targetDim = safeResolveDimension(targetDimId, player);
  if (!targetDim) return;

  const { x, y, z } = dest;
  const isCustom = Boolean(dimMeta.custom);
  const areaId = "etheirys:build_" + (dest.regionId || "dest") + "_" + system.currentTick;

  if (isCustom) {
    await createTempTickingArea(areaId, targetDim, x, y, z, dimMeta);
    stampSafetyPlatform(targetDim, x, y, z);
  }

  player.teleport({ x: x + 0.5, y, z: z + 0.5 }, { dimension: targetDim });

  if (opts.title) {
    try {
      player.onScreenDisplay.setTitle(opts.title, {
        subtitle: opts.subtitle || "",
        fadeInDuration: 5,
        stayDuration: 50,
        fadeOutDuration: 15,
      });
    } catch {
      // ignore display errors
    }
  }

  if (opts.messages) {
    for (const msg of opts.messages) player.sendMessage(msg);
  }

  if (isCustom && dest.regionId) {
    const owner = dest.buildOwner || dest.regionId;
    const alreadyBuilt = getScore("etheirys_built", owner, 0) === 1;
    system.runTimeout(() => {
      try {
        if (!alreadyBuilt) {
          targetDim.runCommand("execute positioned " + x + " " + y + " " + z + " run function build/" + dest.regionId);
          setScore("etheirys_built", owner, 1);
        }
        player.teleport({ x: x + 0.5, y, z: z + 0.5 }, { dimension: targetDim });
      } catch (err) {
        player.sendMessage("§e[Etheirys] Terrain build warning in " + targetDimId + ": §7" + String(err));
      } finally {
        removeTempTickingArea(areaId);
      }
    }, 5);
  } else if (!isCustom && dest.regionNum) {
    setScore("etheirys_build_id", player, dest.regionNum);
    setScore("etheirys_build_timer", player, BUILD_DELAY_TICKS);
  } else if (isCustom) {
    system.runTimeout(() => removeTempTickingArea(areaId), 20);
  }
}

async function handleVisit(player, regionId, crossOnly) {
  const region = REGIONS[regionId];
  if (!region) {
    player.sendMessage("§c[Etheirys] Unknown region '" + regionId + "'. Run /function help for examples.");
    return;
  }
  if (crossOnly && player.dimension.id === region.runtimeDim) return;

  const dimMeta = DIMENSIONS[region.runtimeDim] || { name: region.dimension, custom: false };
  const isCustom = Boolean(dimMeta.custom);
  const messages = [
    (isCustom ? "§a[Etheirys] Entered native dimension §b" : "§a[Etheirys] Returned to §b") +
      dimMeta.name +
      " (" +
      region.runtimeDim +
      ")§a -> §f" +
      region.name +
      " §7[" +
      region.expansion +
      "] at (" +
      region.x +
      ", " +
      region.y +
      ", " +
      region.z +
      ")",
    "§7[Etheirys] Terrain for " +
      region.name +
      " is verified/stamped inside " +
      region.runtimeDim +
      " (built once; your own edits are kept).",
  ];

  await travelToDestination(
    player,
    {
      runtimeDim: region.runtimeDim,
      x: region.x,
      y: region.y,
      z: region.z,
      regionId: region.id,
      regionNum: region.n,
      buildOwner: region.buildOwner,
    },
    {
      title: "§6" + region.name,
      subtitle: "§e" + region.expansion + " §7| §b" + dimMeta.name,
      messages,
    }
  );
}

async function handleGateway(player, gwKey, crossOnly) {
  const gw = GATEWAYS[gwKey];
  if (!gw) {
    player.sendMessage("§c[Etheirys] Unknown gateway '" + gwKey + "'. Run /function help for examples.");
    return;
  }
  if (crossOnly && player.dimension.id === gw.runtimeDim) return;

  const playerEra = getScore("etheirys_era", player, DEFAULT_ERA_INDEX);
  if (playerEra < gw.minEra) {
    player.sendMessage(
      "§7[Etheirys] Gateway '" +
        gw.id +
        "' is sealed in your current Era (requires era >= " +
        gw.minEra +
        "). Use /function era/<era_id> first."
    );
    return;
  }

  const action = gw.direction === "return" ? "Returned through gateway" : "Crossed gateway";
  const messages = [
    "§b[Etheirys] " +
      action +
      ": §f" +
      gw.name +
      "§b -> §a" +
      gw.toDim +
      " (" +
      gw.runtimeDim +
      ") §7/ " +
      (gw.toRegion ?? "?") +
      " (" +
      gw.x +
      ", " +
      gw.y +
      ", " +
      gw.z +
      ")",
    "§7  From: " +
      gw.fromDim +
      " / " +
      gw.fromRegion +
      " | Stability: " +
      gw.stability +
      " | Kind: " +
      gw.kind +
      " | Two-way: " +
      (gw.bidirectional ? "yes" : "no"),
    "§7  Lore: " + gw.lore,
  ];

  await travelToDestination(
    player,
    {
      runtimeDim: gw.runtimeDim,
      x: gw.x,
      y: gw.y,
      z: gw.z,
      regionId: gw.toRegion,
      regionNum: gw.regionNum,
      buildOwner: gw.buildOwner,
    },
    {
      title: "§b" + gw.toDim,
      subtitle: "§f" + gw.name,
      messages,
    }
  );
}

function handleEra(player, eraId) {
  const era = ERAS[eraId];
  if (!era) {
    player.sendMessage("§c[Etheirys] Unknown Era '" + eraId + "'. Valid Eras: " + Object.keys(ERAS).join(", "));
    return;
  }
  setScore("etheirys_era", player, era.index);
  player.sendMessage(
    "§e[Etheirys] Your Era is now " +
      era.name +
      " (" +
      era.id +
      ", index " +
      era.index +
      "). Gateways sealed after this Era stay closed."
  );
}

function handleHelp(player) {
  const dimStatus = Object.keys(DIMENSIONS).map((id) => {
    try {
      world.getDimension(id);
      return "§a" + id;
    } catch {
      return "§c" + id;
    }
  });
  player.sendMessage("§6===== Etheirys Script Engine v" + PACK_VERSION + " =====");
  player.sendMessage("§7Active dimensions: " + dimStatus.join("§7, "));
  player.sendMessage("§a/function visit/<region>§7 or §a/scriptevent etheirys:visit <region>");
  player.sendMessage("§b/function gateways/<gateway>§7 or §b/scriptevent etheirys:gateway <gateway>");
  player.sendMessage("§e/function era/<era>§7 or §e/scriptevent etheirys:era <era>");
}

world.afterEvents.worldLoad.subscribe(() => {
  for (const obj of ["etheirys_era", "etheirys_init", "etheirys_build_id", "etheirys_build_timer", "etheirys_built"]) {
    ensureObjective(obj);
  }
});

system.afterEvents.scriptEventReceive.subscribe((event) => {
  const { id, message, sourceEntity } = event;
  if (!id.startsWith("etheirys:")) return;
  const player = resolvePlayer(sourceEntity);
  if (!player) return;

  const parts = String(message || "").trim().split(/\s+/).filter(Boolean);
  const target = parts[0] || "";
  const crossOnly = parts.includes("cross_only");

  if (id === "etheirys:visit") {
    void handleVisit(player, target, crossOnly);
  } else if (id === "etheirys:gateway") {
    void handleGateway(player, target, crossOnly);
  } else if (id === "etheirys:era") {
    handleEra(player, target);
  } else if (id === "etheirys:help") {
    handleHelp(player);
  }
});
`;

export function renderBedrockScriptMain({ packVersion, defaultEraIndex, buildDelayTicks, dimensions, regions, gateways, eras }) {
  return [
    `// Etheirys World Explorer (Bedrock) v${packVersion} — Native Custom Dimension & Gateway Script Engine`,
    `// Requires Bedrock 26.x with "Beta APIs" enabled in World Settings -> Experiments.`,
    `// Generated from etheirys-atlas-data + etheirys-world-source.`,
    `import { world, system, BlockPermutation } from "@minecraft/server";`,
    "",
    `const PACK_VERSION = ${JSON.stringify(packVersion)};`,
    `const DEFAULT_ERA_INDEX = ${JSON.stringify(defaultEraIndex)};`,
    `const BUILD_DELAY_TICKS = ${JSON.stringify(buildDelayTicks)};`,
    `const DIMENSIONS = ${JSON.stringify(dimensions)};`,
    `const REGIONS = ${JSON.stringify(regions)};`,
    `const GATEWAYS = ${JSON.stringify(gateways)};`,
    `const ERAS = ${JSON.stringify(eras)};`,
    RUNTIME_ENGINE.trimStart(),
  ].join("\n");
}
