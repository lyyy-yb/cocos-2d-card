package protocol;

import battle.Battle.BattleReport;
import battle.Battle.UnitSnapshot;
import net.FrameOuterClass.Frame;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * protobuf 契约的序列化往返测试。
 *
 * <p>为什么要有这条：proto 写错了（比如把 int64 写成 int32、字段号撞车），
 * Java 侧编译得过去，但跨端解码就会错位——而且这种错在联调前不会暴露。
 * <b>能序列化再解回来且完全相等</b>，是契约最起码的自检。
 *
 * <p>类名是 protoc 的默认布局：每个 .proto 一个外层类，消息是它的内部类
 *（battle.proto -> Battle.BattleReport；frame.proto 的消息叫 Frame，
 * 与文件同名撞了，protoc 自动改名 FrameOuterClass.Frame）。
 * 加 option java_multiple_files = true 可以摊平成顶层类，
 * 但那会改动任务书给定的 frame.proto / battle.proto 原文——
 * 宁可保持契约文件原样。
 */
class BattleReportRoundTripTest {

    @Test
    @DisplayName("BattleReport 序列化再反序列化完全相等")
    void battleReportRoundTrips() throws Exception {
        BattleReport report = BattleReport.newBuilder()
                .setBattleId("BR_DUMP_0")
                .setSeed("20261014")
                .setConfigVersion("0.19.0")
                .setResult(1)
                .setMaxRound(30)
                .setElapsedTicks(1234L)
                .setChecksum("9d7c1f124f02e748")
                .setMode(0)
                .addElementList(UnitSnapshot.newBuilder()
                        .setUnitId("1-0")
                        .setSide(1)
                        .setSlot(0)
                        .setCardId(10001)
                        .setHp(18600L)
                        .setMaxHp(18600L)
                        .setAtk(2400L)
                        .setPdef(1300L)
                        .setMdef(1300L)
                        .setSpd(100)
                        .setCrit(1500)
                        .setCritDmg(5000)
                        .setCamp(1)
                        .setUnitType(0)
                        .setIcon("person_501")
                        .addSkillIds(20001)
                        .build())
                .build();

        byte[] bytes = report.toByteArray();
        BattleReport back = BattleReport.parseFrom(bytes);

        assertEquals(report, back, "战报反序列化后必须与原对象完全相等");
        assertEquals(report.getChecksum(), back.getChecksum());
        assertEquals(1, back.getElementListCount());
    }

    @Test
    @DisplayName("Frame 序列化再反序列化完全相等")
    void frameRoundTrips() throws Exception {
        Frame frame = Frame.newBuilder()
                .setSeq(7)
                .setCmd(1060)
                .setCode(0)
                .setTraceId("trace-1")
                .setRid("rid-1")
                .setBody(com.google.protobuf.ByteString.copyFromUtf8("{\"stageId\":203}"))
                .build();

        Frame back = Frame.parseFrom(frame.toByteArray());

        assertEquals(frame, back);
        assertTrue(back.getBody().toStringUtf8().contains("stageId"));
    }
}
