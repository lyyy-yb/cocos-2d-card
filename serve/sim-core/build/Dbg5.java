import java.util.*;

public class Dbg5 {
    public static void main(String[] a) {
        long CTB = 1000L;
        long spdSlow = 100, spdFast = 300;
        long barSlow = 0, barFast = 0;
        long elapsed = 0;
        StringBuilder sb = new StringBuilder();
        for (int turn = 0; turn < 8; turn++) {
            // 复刻引擎的选人逻辑
            long bestBar = Long.MIN_VALUE;
            String who = "?";
            long tick = Long.MAX_VALUE;
            for (int who2 = 0; who2 < 2; who2++) {
                long spd = who2 == 0 ? spdSlow : spdFast;
                long bar = who2 == 0 ? barSlow : barFast;
                long need = spd - bar;
                long dt = need <= 0 ? 0L : (need * CTB + spd - 1L) / spd;
                boolean better;
                if (dt != tick) { better = dt < tick; }
                else { better = bar > bestBar || (bar == bestBar && who2 == 0); }
                if (who2 == 0 || better) {
                    tick = dt; bestBar = bar; who = who2 == 0 ? "SLOW" : "FAST";
                }
            }
            barSlow += spdSlow * tick / CTB;
            barFast += spdFast * tick / CTB;
            elapsed += tick;
            sb.append(String.format("turn=%d who=%s tick=%d barSlow=%d barFast=%d elapsed=%d%n",
                    turn, who, tick, barSlow, barFast, elapsed));
            if (who.equals("SLOW")) barSlow = 0; else barFast = 0;
        }
        System.out.print(sb);
    }
}
