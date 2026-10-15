package com.game.common;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 幂等缓存的响应体读写。
 *
 * <p><b>为什么单独抽出来</b>：幂等需要把响应序列化成字符串存进 {@code idem_record}，
 * 而 Jackson 的 {@code writeValueAsString} 抛的是**受检**异常。于是每个用它的地方
 * 都得写一遍 try/catch——本项目已经在两个 Controller 里各写了一遍同样的代码，
 * 而"这里该 catch 还是该抛"其实是个需要想清楚的决策，不该每处临场决定：
 *
 * <ul>
 *   <li><b>写入</b>失败：业务已经成功了，硬失败会让客户端重试出一个"重复提交"的假错误。
 *       所以包装成 {@link ErrorCode#INTERNAL_ERROR}，由调用方决定要不要放过。</li>
 *   <li><b>回放</b>解析失败：缓存坏了，绝不能回半截数据给客户端（客户端会拿着
 *       缺字段的阵容去开战），只能报错让客户端重试。</li>
 * </ul>
 */
@Component
public class IdempotentCodec {

    private final ObjectMapper mapper;

    public IdempotentCodec(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public String write(Object data) {
        try {
            return mapper.writeValueAsString(data);
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "响应序列化失败");
        }
    }

    /** 把缓存的 JSON 还原成 Map。解析不出来说明缓存坏了，让调用方报错让客户端重试。 */
    public Map<String, Object> readMap(String cachedJson) {
        try {
            return mapper.readValue(cachedJson, new TypeReference<LinkedHashMap<String, Object>>() { });
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "幂等缓存解析失败，请重试");
        }
    }
}