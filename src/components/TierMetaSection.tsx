// 구간 메타: 고른 등급 구간 팀들의 팀컬러 사용률과 평균 전력·구단가치.
// 홈 화면을 좌우 대칭으로 두기 위해 요약 숫자 줄(TierMetaSummary)과 팀컬러 순위 패널(TeamColorRanking)로 나눈다.
import type { ReactNode } from "react";
import { formatBp, formatKst } from "@/lib/format";
import { MoreRows } from "./Disclosure";
import { Explain } from "./Explain";
import { InsufficientPopup } from "./InsufficientPopup";
import { MIN_META_SIDES, type TierMeta } from "@/lib/meta";

const TYPE_LABELS: Record<number, string> = { 11: "클럽", 12: "국가", 13: "특수" };

interface Props {
  meta: TierMeta;
  scopeLabel: string;
  modeLabel: string;
}

/** 구간 메타의 네 숫자. 패널 없이 한 줄로 둔다. */
export function TierMetaSummary({ meta, scopeLabel, modeLabel }: Props) {
  const enough = meta.sides >= MIN_META_SIDES;
  return (
    <section aria-label={`구간 메타 · ${scopeLabel}`}>
      <InsufficientPopup key={`${modeLabel}-${scopeLabel}`} show={!enough} details={[`구간 메타(${scopeLabel} ${modeLabel}): 팀 ${meta.sides}개 (${MIN_META_SIDES}개 필요)`]} />
      <div className="stat-strip stat-center grid-cols-2 md:grid-cols-4">
        <Stat
          label="분석한 팀"
          value={meta.sides.toLocaleString()}
          explain={<p>경기의 한쪽 팀(선발 11명)이 1팀입니다.{meta.computedAt && ` ${formatKst(meta.computedAt)} 집계, 5분마다 갱신.`}</p>}
        />
        <Stat
          label="평균 팀 OVR"
          value={meta.averagePower === null ? "-" : meta.averagePower.toFixed(1)}
          explain={
            <>
              <p className="font-semibold text-fg">선발 11명 평균 · 포지션 OVR + 강화 + 적응도 Lv.5 + 팀컬러</p>
              <p>강화를 아는 {meta.powerSides.toLocaleString()}팀 기준. 집중훈련은 제외합니다.</p>
            </>
          }
        />
        <Stat
          label="평균 선발 가치(하한)"
          value={meta.averageValue === null ? "-" : formatBp(meta.averageValue)}
          explain={
            <>
              <p className="font-semibold text-fg">선발 11명의 강화 단계별 시세 합 · 시세를 아는 {meta.valueSides.toLocaleString()}팀({meta.sides === 0 ? 0 : Math.round((100 * meta.valueSides) / meta.sides)}%) 기준</p>
              <p>인벤 시세는 +10까지만 있어, +11 이상 선수는 같은 카드의 +10 시세로 계산합니다({meta.valueFlooredSides.toLocaleString()}팀). 실제 가치는 이보다 높습니다.</p>
            </>
          }
        />
        <Stat
          label="팀컬러 없는 팀"
          value={meta.sides === 0 ? "-" : `${((100 * meta.noColorSides) / meta.sides).toFixed(1)}%`}
          explain={<p>클럽·국가 팀컬러가 하나도 없는 팀({meta.noColorSides.toLocaleString()}팀).</p>}
        />
      </div>
    </section>
  );
}

/** 많이 쓰는 팀컬러. 국가(nation)와 클럽·특수(club)를 따로 보여 준다. 홈의 세 칸 중 하나라 순위·이름·비율·승률만 둔다. */
export function TeamColorRanking({ meta, scopeLabel, modeLabel, kind }: Props & { kind: "club" | "nation" }) {
  const enough = meta.sides >= MIN_META_SIDES;
  const colors = meta.teamColors.filter((color) => (color.type === 12) === (kind === "nation"));
  const title = kind === "nation" ? "국가 팀컬러" : "클럽 팀컬러";
  return (
    <section className="panel flex flex-col" aria-label={title}>
      <h2 className="panel-title mb-3">{title}</h2>
      {!enough ? (
        <p className="well p-3.5 text-sm text-muted">이 구간의 팀이 {MIN_META_SIDES}개보다 적어 팀컬러 순위를 보여 주지 않습니다.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col" className="w-10">순위</th>
              <th scope="col">팀컬러</th>
              <th scope="col" className="text-right">사용</th>
              <th scope="col" className="text-right">승률</th>
            </tr>
          </thead>
          <tbody>
            <MoreRows colSpan={4} rows={colors.map((color, index) => {
              const small = color.wins + color.losses < MIN_META_SIDES;
              return (
                <tr key={color.id}>
                  <td className="num text-base text-faint">{index + 1}</td>
                  <td className="truncate">
                    {color.type === 13 && <span className="mr-1 text-xs text-faint">{TYPE_LABELS[color.type]}</span>}
                    <span className="font-semibold">{color.name}</span>
                  </td>
                  <td className="text-right text-fg-2" title={`${color.sides}팀 · 평균 ${color.averageLevel.toFixed(1)}단계`}>{color.share.toFixed(1)}%</td>
                  <td className={`text-right font-semibold ${small ? "font-normal text-faint" : ""}`} title={small ? `승패 ${color.wins + color.losses}경기로 표본이 적습니다` : undefined}>
                    {color.winRate === null ? "-" : `${color.winRate.toFixed(1)}%`}
                  </td>
                </tr>
              );
            })} />
          </tbody>
        </table>
      )}
      <Explain>
        <p>{modeLabel} 정상 종료 경기의 팀 {meta.sides.toLocaleString()}개(경기의 한쪽 팀 단위) 기준입니다. 등급을 고르면 그 등급 팀만 셉니다.</p>
                <p>팀컬러는 선발 11명의 소속 이력(임대 포함)과 국적으로 판정합니다. 한 팀에 여러 팀컬러가 켜질 수 있어 비율 합은 100%를 넘습니다. 테마형 팀컬러는 소속 명단을 구할 수 없어 빠지고, 회색 승률은 승패가 {MIN_META_SIDES}경기 미만입니다. 사용 비율에 마우스를 올리면 팀 수와 평균 단계가 보입니다.</p>
      </Explain>
    </section>
  );
}

function Stat({ label, value, explain }: { label: string; value: string; explain?: ReactNode }) {
  return (
    <div>
      <div className="stat-label flex items-center gap-1">
        {label}
        {explain && <Explain label={`${label} 계산 방법`} className="explain-inline explain-center">{explain}</Explain>}
      </div>
      <p className="num mt-1 text-[28px] text-fg">{value}</p>
    </div>
  );
}
