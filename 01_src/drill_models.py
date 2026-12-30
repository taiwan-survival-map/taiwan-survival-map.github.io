"""演練題目的資料格式。正確答案只能引用手冊；官方說法不一致的題目，格式上就不允許計分。"""
from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

Scenario = Literal["war", "quake", "mountain", "river", "coast"]
DRILL_ID = r"^(war|quake|mountain|river|coast)-\d{2}$"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Ref(Strict):
    """指到手冊的一句話，不另外寫答案。"""
    chapter: str
    section: str
    quote: str = Field(min_length=4)  # 必須在該節逐字找得到


class Option(Strict):
    text: str | None = Field(default=None, max_length=30)  # 只有錯誤選項和討論選項可以自己寫
    ref: Ref  # 對的選項直接顯示這句；錯的用它說明原因
    result: Literal["right", "partial", "harm", "open"]
    breaks: str = Field(default="", max_length=60)  # 哪一步會出事
    # 用到真實點位的選項，附近沒有點時換成這兩句
    text_plain: str = Field(default="", max_length=30)
    breaks_plain: str = Field(default="", max_length=60)


class MapNeed(Strict):
    """用到真實點位時，附近要有才放進選項。"""
    kind: Literal["airraid"]
    min_m: int = Field(gt=0)
    max_m: int = Field(gt=0)


class Move(Strict):
    """同一座烽火台裡，動作不一樣的情況，例如毒氣迎面飄來。答完顯示這一句，不顯示烽火台那句。"""
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    if_: str = Field(alias="if", max_length=30)  # 編寫的觸發條件
    then: Ref  # 動作只能引用手冊


class Drill(Strict):
    id: str = Field(pattern=DRILL_ID)
    scenario: Scenario
    kind: Literal["choose", "discuss"]
    level: Literal[1, 2, 3]
    title: str = Field(max_length=20)
    setup: str = Field(pattern=r"^假設", max_length=80)
    options: list[Option] = Field(min_length=2, max_length=4)
    basis: Literal["tw_official", "intl_official", "editorial"]
    source_urls: list[HttpUrl] = Field(min_length=1)
    conflicts: list[str] = []  # 手冊分歧表格的主題名稱
    agree: list[Ref] = []  # 討論題用：各方沒有分歧的部分
    pair_with: str | None = Field(default=None, pattern=DRILL_ID)  # 答案相反的題目要一起出，少一題就兩題都不出
    map_need: MapNeed | None = None
    move: Move | None = None  # 動作和烽火台那句不同時才寫
    hands_on: bool = False  # 要動手的技能，看手機學不會，畫面會提醒去上實體課
    reviewed_on: date

    @model_validator(mode="after")
    def check(self) -> Drill:
        if not self.id.startswith(f"{self.scenario}-"):
            raise ValueError("編號和情境不一致")
        results = [o.result for o in self.options]
        filled = [o for o in self.options if "{" in f"{o.text or ''}{o.breaks}"]
        if bool(filled) != bool(self.map_need) or any(not (o.text_plain and o.breaks_plain) for o in filled):
            raise ValueError("用到真實點位的選項，要另外寫好附近沒有點時的說法")
        if self.kind == "discuss":
            if set(results) != {"open"} or any(o.text is None for o in self.options):
                raise ValueError("討論題不能有對錯，選項文字要自己寫")
            if self.move:
                raise ValueError("討論題沒有標準動作")
            if not self.conflicts:
                raise ValueError("討論題要指到手冊的分歧主題")
            return self
        if self.conflicts or self.basis == "editorial":
            raise ValueError("官方說法不一致，或只是編寫時的判斷，不能計分")
        if results.count("right") != 1 or "open" in results:
            raise ValueError("計分題要剛好一個正確選項")
        for o in self.options:
            if (o.result == "right") != (o.text is None):
                raise ValueError("正確選項不能自己寫，錯誤選項要自己寫")
            if o.result != "right" and not o.breaks:
                raise ValueError("錯誤選項要說明哪一步會出事")
        return self


class Skill(Strict):
    """一座烽火台，就是一個「如果…就…」。同一個動作換三種情境考。"""
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    id: str = Field(pattern=r"^(war|quake|mountain|river|coast)-[a-z]+$")
    name: str = Field(max_length=6)
    if_: str = Field(alias="if", max_length=30)  # 編寫的觸發條件
    then: Ref  # 動作只能引用手冊
    practice: list[str] = Field(min_length=2)
    test: str  # 留著的題目，隔 21 天以上才第一次考
    extra: list[str] = []  # 動作不同的例外題，和 practice 分開放，舊版程式看不懂就不會出
    opposite: str | None = None  # 動作相反的另一座，要排在同一輪，少一座就兩座都不出


class Card(Strict):
    """每輪人人翻一張，和對錯無關，不分稀有度。答案手冊裡都有。"""
    id: str = Field(pattern=r"^card-\d{2}$")
    question: str = Field(max_length=40, pattern=r"？$")
    answer: Ref


class DrillFile(Strict):
    held: dict[str, str] = {}  # 題目編號和原因。先收起來的題目，同一座和相反的一座會跟著收
    known_conflicts: list[str]  # 已經看過、歸類好的分歧主題。手冊多出新的主題，演練就先關閉
    homework: dict[Scenario, str]  # 平時功課，編寫時的建議，不是官方原文
    drills: list[Drill] = Field(min_length=1)
    skills: list[Skill] = Field(min_length=1)
    cards: list[Card] = Field(min_length=1)

    @model_validator(mode="after")
    def check(self) -> DrillFile:
        ids = [d.id for d in self.drills]
        if len(ids) != len(set(ids)):
            raise ValueError("題目編號重複")
        for d in self.drills:
            if d.pair_with and next((x.pair_with for x in self.drills if x.id == d.pair_with), None) != d.id:
                raise ValueError(f"{d.id} 的配對題沒有互相指到")
        if missing := set(self.held) - set(ids):
            raise ValueError(f"要收起來的題目不存在：{missing}")
        by = {d.id: d for d in self.drills}
        used = [i for s in self.skills for i in (*s.practice, *s.extra, s.test)]
        if len(used) != len(set(used)) or set(used) != {d.id for d in self.drills if d.kind == "choose"}:
            raise ValueError("每題計分題要剛好屬於一座烽火台")
        if len({s.id for s in self.skills}) != len(self.skills) or len({c.id for c in self.cards}) != len(self.cards):
            raise ValueError("烽火台或小卡的編號重複")
        for s in self.skills:
            if [i for i in (*s.practice, *s.extra, s.test) if bool(by[i].move) != (i in s.extra)]:
                raise ValueError(f"「{s.name}」的例外題要寫自己的動作，其他題不能寫")
            for i in (*s.practice, *s.extra, s.test):
                right = next(o.ref.quote for o in by[i].options if o.result == "right")
                then = by[i].move.then if by[i].move else s.then
                if by[i].scenario != s.id.split("-")[0] or right not in then.quote:
                    raise ValueError(f"{i} 的答案和烽火台「{s.name}」的動作不一致")
            if s.opposite and next((x.opposite for x in self.skills if x.id == s.opposite), None) != s.id:
                raise ValueError(f"{s.id} 的相反動作沒有互相指到")
        return self
