package com.game.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * shared-config 加载器：只负责把 JSON 读成对象，规则交给 {@link ConfigValidator}。
 *
 * <p>Jackson 保持严格模式：配置里出现 POJO 里没有的字段直接解析失败。
 * 策划把 {@code coolDown} 拼成 {@code cooldown} 这类错误，必须在启动时炸出来，
 * 不能因为「反正读不到那个字段」而安静地用默认值跑一整个版本。
 */
public final class ConfigLoader {

    private final ObjectMapper mapper = JsonMapper.builder().build();
    private final ConfigValidator validator = new ConfigValidator();

    /**
     * 加载配置目录（该目录下必须有 version.json / role.json / skill.json / buff.json / term.json）。
     *
     * @throws ConfigValidationException 文件缺失、解析失败或校验不通过
     */
    public SharedConfig load(Path dir) {
        try {
            ConfigVersion version = readObject(dir.resolve("version.json"), ConfigVersion.class);

            Map<Integer, PersonDef> persons = byInt(readTable(dir, "person.json", PersonDef.class).rows(),
                    PersonDef::id);
            Map<Integer, RoleDef> roles = byInt(readTable(dir, "role.json", RoleDef.class).rows(),
                    RoleDef::id);
            Map<Integer, SkillDef> skills = byInt(readTable(dir, "skill.json", SkillDef.class).rows(),
                    SkillDef::id);
            Map<Integer, BuffDef> buffs = byInt(readTable(dir, "buff.json", BuffDef.class).rows(),
                    BuffDef::id);
            Map<Integer, TermDef> terms = byInt(readTable(dir, "term.json", TermDef.class).rows(),
                    TermDef::id);
            Map<String, ConstDef> consts = byKey(readTable(dir, "const.json", ConstDef.class).rows(),
                    ConstDef::key);
            // 阵营加成没有主键，按表内顺序保序即可
            List<CampDef> camps = readTable(dir, "camp.json", CampDef.class).rows();
            Map<Integer, ChapterDef> chapters = byInt(
                    readTable(dir, "chapter.json", ChapterDef.class).rows(), ChapterDef::id);
            Map<Integer, StageDef> stages = byInt(
                    readTable(dir, "stage.json", StageDef.class).rows(), StageDef::id);
            Map<Integer, DropDef> drops = byInt(
                    readTable(dir, "drop.json", DropDef.class).rows(), DropDef::id);
            // 道具注册表：表名 item，文件是内容线起的 item-proposal.json。
            // 两者故意不同名——改名会让内容线的门禁脚本找不到文件；
            // 对应关系登记在 version.json 的 tables 里。
            Map<String, ItemDef> items = byKey(
                    readTable(dir, "item-proposal.json", ItemDef.class).rows(), ItemDef::key);
            // 波 4 的三张表都是**可选表**：文件不在就当空表，
            // 对应功能返回「未开放」，而不是让整个服务起不来。
            Map<Integer, CardGrowthDef> cardGrowth = byInt(
                    readOptionalTable(dir, "card-growth.json", CardGrowthDef.class).rows(),
                    CardGrowthDef::roleId);
            Map<Integer, EquipSetDef> equipSets = byInt(
                    readOptionalTable(dir, "equip-set.json", EquipSetDef.class).rows(),
                    EquipSetDef::setId);
            Map<Integer, EquipEnhanceDef> equipEnhance = byInt(
                    readOptionalTable(dir, "equip-enhance.json", EquipEnhanceDef.class).rows(),
                    EquipEnhanceDef::level);
            Map<Integer, EquipDecomposeDef> equipDecompose = byInt(
                    readOptionalTable(dir, "equip-decompose-proposal.json", EquipDecomposeDef.class).rows(),
                    EquipDecomposeDef::tier);
            Map<Integer, GachaDef> gachas = byInt(
                    readTable(dir, "gacha.json", GachaDef.class).rows(), GachaDef::id);
            Map<Integer, TaskDef> tasks = byInt(
                    readTable(dir, "task.json", TaskDef.class).rows(), TaskDef::id);
            Map<Integer, GuideDef> guides = byInt(
                    readTable(dir, "guide.json", GuideDef.class).rows(), GuideDef::id);

            // TreeMap 保证按 key 升序；LinkedHashMap 保持这个顺序，遍历顺序稳定。
            SharedConfig config = new SharedConfig(version,
                    new LinkedHashMap<>(persons), new LinkedHashMap<>(roles),
                    new LinkedHashMap<>(skills),
                    new LinkedHashMap<>(buffs), new LinkedHashMap<>(terms),
                    new LinkedHashMap<>(consts), camps,
                    new LinkedHashMap<>(chapters), new LinkedHashMap<>(stages),
                    new LinkedHashMap<>(drops), new LinkedHashMap<>(gachas),
                    new LinkedHashMap<>(tasks), new LinkedHashMap<>(guides),
                    new LinkedHashMap<>(items), new LinkedHashMap<>(cardGrowth),
                    new LinkedHashMap<>(equipSets), new LinkedHashMap<>(equipEnhance),
                    new LinkedHashMap<>(equipDecompose));

            List<String> errors = validator.validate(config, version);
            if (!errors.isEmpty()) {
                StringBuilder sb = new StringBuilder("配置表校验失败，共 ")
                        .append(errors.size()).append(" 个问题：");
                for (String e : errors) {
                    sb.append("\n  - ").append(e);
                }
                throw new ConfigValidationException(sb.toString());
            }
            return config;
        } catch (IOException e) {
            throw new ConfigValidationException("配置表读取失败: " + e.getMessage());
        }
    }

    /**
     * 只读 version.json（不带业务表），版本对齐校验器用它来读基线。
     *
     * <p>基线文件叫 {@code version-baseline.json}，由发布流程维护；
     * 它不在业务表目录里，也不参与行数核对——它的存在只是让
     * "configVersion 变了要有人负责" 这件事能在构建期被机器拦下。
     */
    public ConfigVersion loadVersionOnly(Path dir) {
        try {
            return readObject(dir.resolve("version-baseline.json"), ConfigVersion.class);
        } catch (IOException e) {
            throw new ConfigValidationException("基线版本文件读取失败: " + e.getMessage());
        }
    }

    private interface IdOf<T> {
        int id(T t);
    }

    private interface KeyOf<T> {
        String key(T t);
    }

    /** 数字主键（角色 / 技能 / 增益 / 词条的 id）。 */
    private static <T> Map<Integer, T> byInt(List<T> rows, IdOf<T> idOf) {
        Map<Integer, T> map = new TreeMap<>();
        for (T row : rows) {
            int key = idOf.id(row);
            T prev = map.put(key, row);
            if (prev != null) {
                throw new ConfigValidationException("配置表存在重复 id: " + key);
            }
        }
        return map;
    }

    /**
     * 字符串主键（常量表的 key）。
     *
     * <p>重复 key 必须在解析阶段就炸——「同 key 写了两行」这种错误，
     * 等到运行期读到哪一行算哪一行，结果无法复现。
     */
    private static <T> Map<String, T> byKey(List<T> rows, KeyOf<T> keyOf) {
        Map<String, T> map = new TreeMap<>();
        for (T row : rows) {
            String key = keyOf.key(row);
            T prev = map.put(key, row);
            if (prev != null) {
                throw new ConfigValidationException("配置表存在重复 key: " + key);
            }
        }
        return map;
    }

    /**
     * 读一张**可选表**：文件不在就返回空表。
     *
     * <p>为什么需要它：波 4 的卡牌养成/装备三表由内容线出表。
     * 在内容线出表之前，服务端必须能照常启动（升级、抽卡、战斗都要用），
     * 只是养成类接口返回「未开放」。缺表就崩，等于让一张内容表绑架整个服务。
     */
    private <T> TableDef<T> readOptionalTable(Path dir, String file, Class<T> rowType) throws IOException {
        Path p = dir.resolve(file);
        if (!Files.exists(p)) {
            return new TableDef<>(null, List.of());
        }
        return readTable(dir, file, rowType);
    }

    private <T> TableDef<T> readTable(Path dir, String file, Class<T> rowType) throws IOException {
        return mapper.readValue(read(dir.resolve(file)),
                mapper.getTypeFactory().constructParametricType(TableDef.class, rowType));
    }
    private <T> T readObject(Path path, Class<T> type) throws IOException {
        return mapper.readValue(read(path), type);
    }

    private byte[] read(Path p) throws IOException {
        if (!Files.exists(p)) {
            throw new ConfigValidationException("配置文件不存在: " + p);
        }
        return Files.readAllBytes(p);
    }
}