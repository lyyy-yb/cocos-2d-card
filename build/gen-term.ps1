# 一次性工具：把 role/skill/buff 三张表里的中文文案抽成 term.json，并把原表字段换成词条 id。
# 用完即弃，不进仓库。抽取规则：
#   10001+ NAME 人物名 / 20001+ SKILL_NAME 技能名 / 30001+ SKILL_DESC 技能描述
#   40001+ BIO 出处 / 50001+ BUFF_NAME 增益名 / 60001+ BUFF_DESC 增益描述
#
# 排版说明：这里按三张表的固定结构显式排版，不用 ConvertTo-Json（它的双空格缩进没法给人看），
# 也不走通用递归格式化（PowerShell 里字典与集合的判定顺序极易踩成死循环）。
$ErrorActionPreference = 'Stop'
$enc = New-Object System.Text.UTF8Encoding($false)
$cfgDir = 'E:\youxi\sanguo\shared-config'

function Read-Json($p) {
    [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
}
function Save-Text($p, $lines) {
    [System.IO.File]::WriteAllText($p, (($lines -join "`n") + "`n"), $enc)
}
function Esc($s) { '"' + ([string]$s).Replace('\', '\\').Replace('"', '\"') + '"' }

# 扁平对象（效果行、trigger 行）单行输出，属性按原顺序、跳过 null
function Flat($o, $indent) {
    $pad = ' ' * $indent
    $parts = @()
    foreach ($p in $o.PSObject.Properties) {
        if ($null -eq $p.Value) { continue }
        $v = $p.Value
        if ($v -is [bool]) { $sv = if ($v) { 'true' } else { 'false' } }
        elseif ($v -is [string]) { $sv = Esc $v }
        else { $sv = [string]$v }
        $parts += ((Esc $p.Name) + ': ' + $sv)
    }
    return $pad + '{ ' + ($parts -join ', ') + ' }'
}
function Arr($list) { '[' + (($list | ForEach-Object { [string]$_ }) -join ', ') + ']' }

$roleT = Read-Json "$cfgDir\role.json"
$skillT = Read-Json "$cfgDir\skill.json"
$buffT = Read-Json "$cfgDir\buff.json"

$terms = New-Object System.Collections.ArrayList
function Add-Term($id, $zh, $type, $from) {
    if ([string]::IsNullOrWhiteSpace($zh)) { throw "空文案，拒绝写入 term：type=$type from=$from" }
    [void]$terms.Add([pscustomobject]@{ id = $id; zh = [string]$zh; exZh = ''; type = $type })
}

# ---------------- role：name -> nameTerm，bioSource -> bioTerm ----------------
$idName = 10001; $idBio = 40001
$roleLines = @('{', '  "table": "role",', '  "rows": [')
$i = 0
foreach ($r in $roleT.rows) {
    Add-Term $idName $r.name 'NAME' "role $($r.id)";      $rNameTerm = $idName; $idName++
    Add-Term $idBio $r.bioSource 'BIO' "role $($r.id)";   $rBioTerm = $idBio;   $idBio++
    $i++
    $comma = if ($i -lt $roleT.rows.Count) { ',' } else { '' }
    $roleLines += '    {'
    $roleLines += ('      "id": {0}, "nameTerm": {1}, "rarity": {2}, "camp": {3}, "profession": {4},' -f
        $r.id, $rNameTerm, $r.rarity, (Esc $r.camp), (Esc $r.profession))
    $roleLines += ('      "historyTag": {0}, "alignment": {1}, "bioTerm": {2},' -f
        (Esc $r.historyTag), (Esc $r.alignment), $rBioTerm)
    $roleLines += ('      "base": {0},' -f (Flat $r.base 2).Substring(2))
    $roleLines += ('      "growth": {0}, "skills": {1},' -f (Flat $r.growth 2).Substring(2), (Arr $r.skills))
    $roleLines += ('      "rarityColor": {0},' -f (Esc $r.rarityColor))
    $roleLines += ('      "art": {0}' -f (Flat $r.art 2).Substring(2))
    $roleLines += ('    }' + $comma)
}
$roleLines += '  ]'; $roleLines += '}'
Save-Text "$cfgDir\role.json" $roleLines

# ---------------- skill：name -> nameTerm，desc -> descTerm ----------------
$idSkillName = 20001; $idSkillDesc = 30001
$skillLines = @('{', '  "table": "skill",', '  "rows": [')
$i = 0
foreach ($s in $skillT.rows) {
    Add-Term $idSkillName $s.name 'SKILL_NAME' "skill $($s.id)";   $sNameTerm = $idSkillName; $idSkillName++
    Add-Term $idSkillDesc $s.desc 'SKILL_DESC' "skill $($s.id)";   $sDescTerm = $idSkillDesc; $idSkillDesc++
    $i++
    $comma = if ($i -lt $skillT.rows.Count) { ',' } else { '' }
    $skillLines += '    {'
    $skillLines += ('      "id": {0}, "nameTerm": {1}, "slotType": {2}, "trigger": {3},' -f
        $s.id, $sNameTerm, (Esc $s.slotType), (Flat $s.trigger 2).Substring(2))
    $skillLines += ('      "cooldown": {0}, "priority": {1}, "damageType": {2}, "targetType": {3},' -f
        $s.cooldown, $s.priority, (Esc $s.damageType), (Esc $s.targetType))
    if ($s.builtIn) { $skillLines += ('      "builtIn": true,') }
    $skillLines += ('      "descTerm": {0},' -f $sDescTerm)
    $skillLines += '      "effects": ['
    $n = @($s.effects).Count
    for ($k = 0; $k -lt $n; $k++) {
        $ec = if ($k -lt $n - 1) { ',' } else { '' }
        $skillLines += ('        {0}{1}' -f (Flat $s.effects[$k] 2).Substring(2), $ec)
    }
    $skillLines += '      ]'
    $skillLines += ('    }' + $comma)
}
$skillLines += '  ]'; $skillLines += '}'
Save-Text "$cfgDir\skill.json" $skillLines

# ---------------- buff：name -> nameTerm，desc -> descTerm ----------------
$idBuffName = 50001; $idBuffDesc = 60001
$buffLines = @('{', '  "table": "buff",', '  "rows": [')
$i = 0
foreach ($b in $buffT.rows) {
    Add-Term $idBuffName $b.name 'BUFF_NAME' "buff $($b.id)";  $bNameTerm = $idBuffName; $idBuffName++
    Add-Term $idBuffDesc $b.desc 'BUFF_DESC' "buff $($b.id)";  $bDescTerm = $idBuffDesc; $idBuffDesc++
    $i++
    $comma = if ($i -lt $buffT.rows.Count) { ',' } else { '' }
    $buffLines += '    {'
    $buffLines += ('      "id": {0}, "nameTerm": {1}, "type": {2}, "attr": {3}, "value": {4},' -f
        $b.id, $bNameTerm, (Esc $b.type), (Esc $b.attr), $b.value)
    $buffLines += ('      "target": {0}, "rounds": {1}, "stackable": {2}, "dispelable": {3}, "descTerm": {4}' -f
        (Esc $b.target), $b.rounds, $(if ($b.stackable) { 'true' } else { 'false' }),
        $(if ($b.dispelable) { 'true' } else { 'false' }), $bDescTerm)
    $buffLines += ('    }' + $comma)
}
$buffLines += '  ]'; $buffLines += '}'
Save-Text "$cfgDir\buff.json" $buffLines

# ---------------- term：按 type 排序输出，方便人读与 diff ----------------
$order = @{ 'NAME' = 0; 'SKILL_NAME' = 1; 'BUFF_NAME' = 2; 'BIO' = 3; 'SKILL_DESC' = 4; 'BUFF_DESC' = 5 }
$termRows = @($terms | Sort-Object { $order[$_.type] }, { $_.id })
$termLines = @('{', '  "table": "term",', '  "rows": [')
$i = 0
foreach ($t in $termRows) {
    $i++
    $comma = if ($i -lt $termRows.Count) { ',' } else { '' }
    $termLines += ('    {{ "id": {0}, "zh": {1}, "exZh": "", "type": {2} }}{3}' -f
        $t.id, (Esc $t.zh), (Esc $t.type), $comma)
}
$termLines += '  ]'; $termLines += '}'
Save-Text "$cfgDir\term.json" $termLines

Write-Output ("term 行数 = {0}" -f $termRows.Count)
foreach ($g in ($termRows | Group-Object type | Sort-Object Name)) { Write-Output ("  {0}: {1}" -f $g.Name, $g.Count) }
