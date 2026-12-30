"""Streamlit app: browse 2026 TEST flights and see the saved forecasts next to what happened.
The Flights, Test results and Insights pages read saved files only; nothing is re-scored.
The What-if page (exploratory) scores one made-up flight with the frozen early model.
Run from the project root: python -m streamlit run app/app.py"""
from datetime import date as Date
from datetime import time, timedelta
from pathlib import Path

import duckdb
import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from plotly.subplots import make_subplots

import what_if

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output"
PREDICTIONS = (OUT / "test_predictions.parquet").as_posix()
ADFLIGHT = (ROOT / "data/derived/adflight.parquet").as_posix()
FEATURES = (ROOT / "data/derived/same_day_features.parquet").as_posix()

AIRPORTS = {"EWR": "Newark", "JFK": "New York JFK", "LGA": "LaGuardia", "PHL": "Philadelphia"}
OUTCOMES = {"UNDER_30": "Under 30 min late", "LATE_30_PLUS": "30+ min late",
            "CANCELLED": "Cancelled"}
MODELS = {"baseline": "Baseline", "early": "Early (7 days)", "same_day": "Same-day (3 hours)",
          "early_sensitivity": "Early sensitivity"}
AIRLINES = {"AA": "American", "AS": "Alaska", "B6": "JetBlue", "DL": "Delta", "F9": "Frontier",
            "G4": "Allegiant", "HA": "Hawaiian", "MQ": "Envoy Air", "NK": "Spirit",
            "OH": "PSA Airlines", "OO": "SkyWest", "UA": "United", "WN": "Southwest",
            "YX": "Republic"}
CANCEL_REASONS = {"A": "airline", "B": "weather", "C": "air traffic system", "D": "security"}

# Look and feel. The accent matches primaryColor in .streamlit/config.toml.
REPO = "https://github.com/joshmathew2006/flight-delay-predictor"
ACCENT, INK, MUTED, GRID = "#2a78d6", "#1f2328", "#666666", "#e7e7e7"
# Outcome: (bar color, label color inside the bar)
BAR_COLORS = {"UNDER_30": (ACCENT, "#ffffff"), "LATE_30_PLUS": ("#eda100", "#0b0b0b"),
              "CANCELLED": ("#e34948", "#ffffff")}
# Outcome: (badge color, icon)
BADGES = {"UNDER_30": ("green", ":material/check_circle:"),
          "LATE_30_PLUS": ("orange", ":material/schedule:"),
          "CANCELLED": ("red", ":material/cancel:")}

# Insights page
EXPLORATORY = "Exploratory: not part of the pre-registered analysis"
RATES = {"on_time_pct": "On time (under 15 min)", "late_30_pct": "30+ min late",
         "cancelled_pct": "Cancelled"}
SPLITS = {"TRAIN": "2023-24", "TUNE": "2025", "TEST": "2026"}
GROUPINGS = {"airline": "Airline", "airport": "Airport", "hour": "Scheduled hour",
             "month": "Month", "day_of_week": "Day of week"}
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MIN_GROUP_FLIGHTS = 500
# Time block: (label, line color, dash)
BLOCKS = {"MORNING": ("Morning (5:00-11:59)", ACCENT, "solid"),
          "AFTERNOON": ("Afternoon (12:00-16:59)", "#eb6834", "dash"),
          "EVENING": ("Evening (17:00-21:59)", "#1baf7a", "dot"),
          "NIGHT": ("Night (22:00-4:59)", "#4a3aa7", "dashdot")}


@st.cache_data
def test_dates():
    """First and last date in the TEST period."""
    return duckdb.connect().execute(
        "SELECT min(FL_DATE), max(FL_DATE) FROM read_parquet(?) WHERE SPLIT = 'TEST'",
        [ADFLIGHT]).fetchone()


@st.cache_data(max_entries=100)
def load_day(airport, date):
    """One airport-day of TEST flights with their saved probabilities."""
    return duckdb.connect().execute("""
        WITH day AS (
            SELECT FLIGHT_ID, OP_UNIQUE_CARRIER, TAIL_NUM, DEST, DISTANCE, CRS_DEP_TIME,
                   DEP_TIME, DEP_DELAY_NEW, CANCELLATION_CODE, DIVERTED, OUTCOME
            FROM read_parquet(?)
            WHERE SPLIT = 'TEST' AND ORIGIN = ? AND FL_DATE = ?
        )
        SELECT day.*, f.HAS_PREV_LINK,
               p.early_UNDER_30, p.early_LATE_30_PLUS, p.early_CANCELLED,
               p.same_day_UNDER_30, p.same_day_LATE_30_PLUS, p.same_day_CANCELLED
        FROM day
        JOIN read_parquet(?) p USING (FLIGHT_ID)
        JOIN read_parquet(?) f USING (FLIGHT_ID)
        ORDER BY CRS_DEP_TIME, OP_UNIQUE_CARRIER, DEST, FLIGHT_ID
    """, [ADFLIGHT, airport, date, PREDICTIONS, FEATURES]).df()


@st.cache_data
def load_results(name):
    return pd.read_csv(OUT / f"{name}.csv")


def clock(hhmm):
    return f"{hhmm[:2]}:{hhmm[2:]}" if isinstance(hhmm, str) else "unknown"


def airline(code):
    return AIRLINES.get(code, code)


def what_happened(flight):
    """Plain sentence describing the actual outcome."""
    if flight["OUTCOME"] == "CANCELLED":
        reason = CANCEL_REASONS.get(flight["CANCELLATION_CODE"])
        return "Cancelled" + (f" (reason: {reason})" if reason else "")
    delay = int(flight["DEP_DELAY_NEW"])
    text = f"Left at {clock(flight['DEP_TIME'])}, " + (
        f"{delay} min late" if delay > 0 else "on time or early")
    return text + (". Later diverted" if flight["DIVERTED"] else "")


def style(fig, height):
    """Shared chart look: white background, quiet grid, theme font sizes."""
    fig.update_layout(height=height, margin={"l": 10, "r": 10, "t": 40, "b": 10},
                      paper_bgcolor="#ffffff", plot_bgcolor="#ffffff",
                      font={"family": "Source Sans, sans-serif", "size": 14, "color": INK},
                      hoverlabel={"bgcolor": "#ffffff", "font": {"color": INK}})
    fig.update_xaxes(gridcolor=GRID, zeroline=False, tickfont={"color": MUTED}, fixedrange=True)
    fig.update_yaxes(gridcolor=GRID, zeroline=False, tickfont={"color": MUTED}, fixedrange=True)
    return fig


def probability_chart(flight, forecasts=None):
    """One stacked bar per forecast, split into the three outcomes."""
    forecasts = forecasts or {"early": "Early (7 days before)",
                              "same_day": "Same-day (3 hours before)"}
    fig = go.Figure()
    for outcome, label in OUTCOMES.items():
        color, text_color = BAR_COLORS[outcome]
        shares = [100 * flight[f"{m}_{outcome}"] for m in forecasts]
        fig.add_bar(
            name=label, x=shares, y=list(forecasts.values()), orientation="h", width=0.55,
            marker={"color": color, "line": {"color": "#ffffff", "width": 2}},
            # Narrow segments have no room for a label; hover and the table show them.
            text=[f"{v:.1f}%" if v >= 8 else "" for v in shares],
            textposition="inside", insidetextanchor="middle", textangle=0,
            textfont={"color": text_color},
            hovertemplate=f"%{{y}}<br>{label}: %{{x:.1f}}%<extra></extra>")
    style(fig, 220)
    fig.update_layout(barmode="stack", barcornerradius=4,
                      legend={"orientation": "h", "x": 0, "y": 1.02, "yanchor": "bottom",
                              "traceorder": "normal", "itemclick": False,
                              "itemdoubleclick": False})
    fig.update_xaxes(range=[0, 100], ticksuffix="%")
    fig.update_yaxes(autorange="reversed", showgrid=False, tickfont={"color": INK})
    return fig


def calibration_chart(deciles, model):
    """Predicted vs observed rate by risk decile, one panel per outcome."""
    rows = deciles[deciles["model"] == model]
    parts = {o: rows[rows["outcome"] == o].sort_values("decile") for o in OUTCOMES}
    fig = make_subplots(rows=1, cols=3, horizontal_spacing=0.08, subplot_titles=[
        f"{label}: {int(parts[o]['within_3_pts'].sum())}/10 within 3 pts"
        for o, label in OUTCOMES.items()])
    for col, d in enumerate(parts.values(), start=1):
        first = col == 1  # one legend entry for all three panels
        predicted, observed = 100 * d["predicted"], 100 * d["observed"]
        top = max(predicted.max(), observed.max()) * 1.08
        fig.add_scatter(x=[0, top, top, 0], y=[-3, top - 3, top + 3, 3], fill="toself",
                        mode="lines", line={"width": 0}, fillcolor="#e6e6e6", hoverinfo="skip",
                        name="Within 3 points", legendgroup="band", showlegend=first,
                        row=1, col=col)
        fig.add_scatter(x=[0, top], y=[0, top], mode="lines", hoverinfo="skip",
                        line={"color": "#8a8a8a", "width": 1, "dash": "dash"},
                        name="Perfect calibration", legendgroup="line", showlegend=first,
                        row=1, col=col)
        fig.add_scatter(
            x=predicted, y=observed, mode="lines+markers", name="Risk decile",
            legendgroup="decile", showlegend=first, line={"color": ACCENT, "width": 2},
            marker={"size": 10, "line": {"color": ACCENT, "width": 2},
                    "color": [ACCENT if ok else "#ffffff" for ok in d["within_3_pts"]]},
            customdata=d[["decile", "gap_pts", "flights"]].to_numpy(),
            hovertemplate="Decile %{customdata[0]}<br>Predicted %{x:.1f}%<br>"
                          "Observed %{y:.1f}%<br>Gap %{customdata[1]:+.1f} pts<br>"
                          "%{customdata[2]:,} flights<extra></extra>",
            row=1, col=col)
        fig.update_xaxes(range=[0, top], title_text="Predicted", row=1, col=col)
        fig.update_yaxes(range=[0, top], row=1, col=col)
    style(fig, 440)
    fig.update_xaxes(ticksuffix="%")
    fig.update_yaxes(ticksuffix="%")
    fig.update_yaxes(title_text="Observed", row=1, col=1)
    fig.update_annotations(font={"size": 15, "color": INK})
    fig.update_layout(legend={"orientation": "h", "x": 0, "y": -0.2, "yanchor": "top",
                              "itemclick": False, "itemdoubleclick": False})
    return fig


def show_chart(fig):
    st.plotly_chart(fig, theme=None, config={"displayModeBar": False})


def flights_page():
    st.header("Forecast vs what happened")
    first, last = test_dates()
    with st.sidebar:
        airport = st.selectbox("Airport", list(AIRPORTS),
                               format_func=lambda a: f"{a} - {AIRPORTS[a]}")
        date = st.date_input("Date", value=first, min_value=first, max_value=last)

    day = load_day(airport, date)
    if day.empty:
        st.info("No flights for this airport and date.")
        return
    # The tail number stays out of this list: it is missing only for cancelled flights.
    labels = [f"{clock(f.CRS_DEP_TIME)}  {airline(f.OP_UNIQUE_CARRIER)} to {f.DEST}"
              for f in day.itertuples()]
    # Number the few flights that share a time, airline and destination.
    copy = day.groupby(["CRS_DEP_TIME", "OP_UNIQUE_CARRIER", "DEST"]).cumcount() + 1
    labels = [f"{label} (flight {n})" if n > 1 else label for label, n in zip(labels, copy)]
    row = st.selectbox(f"Flight ({len(day)} that day)", range(len(day)),
                       format_func=lambda i: labels[i], key=f"flight_{airport}_{date}")
    flight = day.iloc[row]

    tail = flight["TAIL_NUM"] if isinstance(flight["TAIL_NUM"], str) else "not reported"
    with st.container(border=True):
        details = {
            "Scheduled (local time)": f"{date:%b} {date.day}, {clock(flight['CRS_DEP_TIME'])}",
            "Airline": airline(flight["OP_UNIQUE_CARRIER"]),
            "Route": f"{airport} → {flight['DEST']} ({flight['DISTANCE']:.0f} miles)",
            "Tail number": tail,
        }
        for column, (label, value) in zip(st.columns(4), details.items()):
            column.caption(label)
            column.markdown(f"**{value}**")
        color, icon = BADGES[flight["OUTCOME"]]
        with st.container(horizontal=True, vertical_alignment="center"):
            st.markdown("What happened:", width="content")
            st.badge(OUTCOMES[flight["OUTCOME"]], icon=icon, color=color)
            st.markdown(what_happened(flight), width="content")

    st.subheader("Same-day forecast")
    for column, (outcome, label) in zip(st.columns(3), OUTCOMES.items()):
        change = 100 * (flight[f"same_day_{outcome}"] - flight[f"early_{outcome}"])
        column.metric(label, f"{100 * flight[f'same_day_{outcome}']:.1f}%",
                      delta=f"{change:+.1f} pts vs early" if flight["HAS_PREV_LINK"] else None,
                      delta_color="normal" if outcome == "UNDER_30" else "inverse",
                      border=True)
    if not flight["HAS_PREV_LINK"]:
        st.info("This plane's previous flight could not be linked, so the same-day forecast "
                "is the early forecast.")

    st.subheader("Early vs same-day")
    show_chart(probability_chart(flight))
    with st.expander("View as table"):
        st.table(pd.DataFrame({
            "Outcome": list(OUTCOMES.values()),
            "Early": [f"{100 * flight[f'early_{o}']:.1f}%" for o in OUTCOMES],
            "Same-day": [f"{100 * flight[f'same_day_{o}']:.1f}%" for o in OUTCOMES],
        }).set_index("Outcome"))
    st.caption("One flight cannot show whether a forecast is good. A 20% risk should still "
               "happen about 1 time in 5. See the Test results page.")


def results_page():
    st.header("Final test results (2026)")
    brier = load_results("test_brier")
    comparisons = load_results("test_comparisons")
    passes = load_results("test_pass")
    st.caption(f"{brier['test_flights'].iloc[0]:,} flights over {brier['test_dates'].iloc[0]} "
               "days. The test was run once, with frozen models.")

    st.subheader("Brier score")
    st.write("Average squared error of the three probabilities. Lower is better (0 is perfect, "
             "2 is worst). Intervals are 95% bootstrap intervals, resampling calendar dates.")
    verdicts = passes.set_index("model")
    for column, score in zip(st.columns(len(brier)), brier.itertuples()):
        with column.container(border=True):
            st.metric(MODELS[score.model], f"{score.brier:.3f}")
            st.caption(f"95% CI {score.ci_lower:.3f} to {score.ci_upper:.3f}")
            if score.model not in verdicts.index:
                st.badge("Reference", icon=":material/flag:", color="gray")
            elif verdicts.loc[score.model, "passes"]:
                st.badge("PASS", icon=":material/check_circle:", color="green")
            else:
                st.badge("FAIL", icon=":material/cancel:", color="red")
    st.caption("PASS and FAIL come from the pass rule below. The baseline is the reference, "
               "so it has no verdict.")

    st.write("Differences between models on the same flights. Below 0 means the first model "
             "is better.")
    st.table(pd.DataFrame({
        "Comparison": [f"{MODELS[r.model]} vs {MODELS[r.comparison]}"
                       for r in comparisons.itertuples()],
        "Role": comparisons["role"],
        "Difference": comparisons["difference"].map("{:.3f}".format),
        "95% CI": [f"{r.ci_lower:.3f} to {r.ci_upper:.3f}" for r in comparisons.itertuples()],
    }).set_index("Comparison"))

    st.subheader("Pass rule")
    st.write("To pass, a model must beat its comparison, and its predicted and observed rates "
             "must be within 3 points in at least 8 of 10 risk deciles for every outcome.")
    table = pd.DataFrame({
        "Model": passes["model"].map(MODELS),
        "Compared with": passes["comparison"].map(MODELS),
        "Beats it": passes["beats_comparison"].map({True: "Yes", False: "No"}),
    })
    for outcome, label in OUTCOMES.items():
        table[f"{label}: deciles OK"] = passes[f"good_deciles_{outcome}"].map("{}/10".format)
    table["Result"] = passes["passes"].map({True: "✅ Pass", False: "❌ Fail"})
    st.table(table.set_index("Model"))

    st.subheader("Calibration")
    st.write("Each dot is a tenth of the flights, ranked by predicted risk. In the grey "
             "band, the predicted and observed rates are within 3 points. Hollow dots are "
             "outside it.")
    model = st.radio("Model", list(MODELS), format_func=MODELS.get, index=1, horizontal=True)
    deciles = load_results("test_calibration_deciles")
    show_chart(calibration_chart(deciles, model))
    with st.expander("View as table"):
        rows = deciles[deciles["model"] == model]
        st.dataframe(pd.DataFrame({
            "Outcome": rows["outcome"].map(OUTCOMES),
            "Decile": rows["decile"],
            "Flights": rows["flights"],
            "Predicted": (100 * rows["predicted"]).map("{:.1f}%".format),
            "Observed": (100 * rows["observed"]).map("{:.1f}%".format),
            "Gap (pts)": rows["gap_pts"].map("{:+.1f}".format),
            "Within 3 pts": rows["within_3_pts"],
        }), hide_index=True)

    st.caption("Limits: the data shows the plane that actually flew, which may not have been "
               "assigned 3 hours ahead, so same-day results may be somewhat optimistic. "
               "Early sensitivity is a labeled extra analysis, not a primary result.")


@st.cache_data
def load_insight(name):
    return pd.read_csv(OUT / "insights" / f"{name}.csv")


def view_data(table):
    with st.expander("View as table"):
        st.dataframe(table, hide_index=True)


def rate_panels(labels, data, horizontal=False):
    """On-time, 30+ late and cancelled rates side by side, each on its own scale."""
    fig = make_subplots(rows=1, cols=3, subplot_titles=list(RATES.values()),
                        shared_yaxes=horizontal, horizontal_spacing=0.06)
    show_text = len(data) <= 14
    for col, measure in enumerate(RATES, start=1):
        values = data[measure]
        axes = ({"x": values, "y": labels, "orientation": "h"} if horizontal
                else {"x": labels, "y": values})
        value, label = ("x", "y") if horizontal else ("y", "x")
        fig.add_bar(**axes, marker_color=ACCENT, showlegend=False, customdata=data["flights"],
                    text=[f"{v:.1f}" for v in values] if show_text else None,
                    textposition="outside", cliponaxis=False,
                    hovertemplate=f"%{{{label}}}<br>%{{{value}:.1f}}% of "
                                  "%{customdata:,} flights<extra></extra>",
                    row=1, col=col)
        axis = {"range": [0, 1.18 * values.max()], "ticksuffix": "%", "row": 1, "col": col}
        fig.update_xaxes(**axis) if horizontal else fig.update_yaxes(**axis)
    style(fig, 120 + 28 * len(data) if horizontal else 340)
    if horizontal:
        fig.update_yaxes(autorange="reversed", showgrid=False)
    else:
        fig.update_xaxes(type="category", showgrid=False)
    fig.update_annotations(font={"size": 15, "color": INK})
    fig.update_layout(bargap=0.3, barcornerradius=4)
    return fig


def split_section():
    st.subheader("How 2026 differs from earlier years")
    data = load_insight("rates_by_split")
    same = data[data["months"] == "Jan-Aug"].set_index("split").loc[list(SPLITS)].reset_index()
    train, test = same.iloc[0], same.iloc[-1]
    st.markdown(f"**Takeaway:** comparing January to August only, 30+ minute delays went from "
                f"{train['late_30_pct']:.1f}% in 2023-24 to {test['late_30_pct']:.1f}% in 2026, "
                f"and cancellations from {train['cancelled_pct']:.1f}% to "
                f"{test['cancelled_pct']:.1f}%.")
    show_chart(rate_panels(list(SPLITS.values()), same))
    st.caption("The 2026 data ends in August, so the chart uses the same months in every year. "
               "The table also has all months.")
    view_data(data)


def group_section():
    st.subheader("Rates by airline, airport and time (2023-24)")
    grouping = st.radio("Group by", list(GROUPINGS), format_func=GROUPINGS.get, horizontal=True)
    data = load_insight("train_rates_by_group")
    data = data[(data["grouping"] == grouping) & (data["flights"] >= MIN_GROUP_FLIGHTS)]
    if grouping in ("airline", "airport"):
        data = data.sort_values("late_30_pct", ascending=False)
        labels = [airline(v) if grouping == "airline" else AIRPORTS[v] for v in data["level"]]
    else:
        data = data.assign(level=data["level"].astype(int)).sort_values("level")
        name = {"hour": lambda v: f"{v:02d}:00", "month": lambda v: MONTHS[v - 1],
                "day_of_week": lambda v: DAYS[v - 1]}[grouping]
        labels = [name(v) for v in data["level"]]
    late = data["late_30_pct"].to_numpy()
    high, low = late.argmax(), late.argmin()
    st.markdown(f"**Takeaway:** 30+ minute delays were most common for {labels[high]} "
                f"({late[high]:.1f}%) and least common for {labels[low]} ({late[low]:.1f}%).")
    show_chart(rate_panels(labels, data, horizontal=grouping in ("airline", "airport")))
    st.caption("Percent of all scheduled flights. Flights 15 to 29 minutes late are in none of "
               "the three. These are raw rates: airlines fly different routes and times, so "
               "this is not a fair ranking. Groups under "
               f"{MIN_GROUP_FLIGHTS} flights are hidden.")
    view_data(data)


def route_chart(rows):
    fig = go.Figure()
    names = [f"{r.origin} → {r.dest}" for r in rows.itertuples()]
    for measure, outcome in [("late_30_pct", "LATE_30_PLUS"), ("cancelled_pct", "CANCELLED")]:
        fig.add_bar(x=rows[measure], y=names, orientation="h", name=OUTCOMES[outcome],
                    marker={"color": BAR_COLORS[outcome][0],
                            "line": {"color": "#ffffff", "width": 1}},
                    customdata=rows["flights"],
                    hovertemplate="%{y}: %{x:.1f}% of %{customdata:,} flights")
    style(fig, 480)
    fig.update_layout(barmode="stack", bargap=0.3,
                      legend={"orientation": "h", "x": 0, "y": 1.02, "yanchor": "bottom",
                              "traceorder": "normal"})
    fig.update_xaxes(ticksuffix="%")
    fig.update_yaxes(autorange="reversed", showgrid=False)
    return fig


def route_section():
    st.subheader("Best and worst routes (2023-24)")
    data = load_insight("train_routes")
    lists = {name: data[data["list"] == name].sort_values("rank") for name in ("worst", "best")}
    worst, best = lists["worst"].iloc[0], lists["best"].iloc[0]
    st.markdown(f"**Takeaway:** {worst['origin']} to {worst['dest']} was the worst, with "
                f"{worst['disrupted_pct']:.1f}% of flights 30+ minutes late or cancelled. "
                f"{best['origin']} to {best['dest']} was the best, at "
                f"{best['disrupted_pct']:.1f}%.")
    top = 1.05 * data["disrupted_pct"].max()  # same scale, so the two lists can be compared
    for column, (name, rows) in zip(st.columns(2), lists.items()):
        column.markdown(f"**{name.title()} {len(rows)}**")
        with column:
            show_chart(route_chart(rows).update_xaxes(range=[0, top]))
    st.caption("Routes with at least 500 flights, ranked by 30+ minutes late plus cancelled. "
               "The extremes of any ranking are partly luck.")
    view_data(data)


def importance_section():
    st.subheader("What the models rely on")
    data = load_insight("feature_importance")
    tops = {m: data[data["model"] == m].nlargest(10, "gain_pct") for m in ("early", "same_day")}
    early, same_day = tops["early"].iloc[0], tops["same_day"].iloc[0]
    st.markdown(f"**Takeaway:** the early model leans most on `{early['feature']}` "
                f"({early['gain_pct']:.0f}% of total gain), and the same-day model on "
                f"`{same_day['feature']}` ({same_day['gain_pct']:.0f}%).")
    for column, (model, rows) in zip(st.columns(2), tops.items()):
        fig = go.Figure(go.Bar(
            x=rows["gain_pct"], y=rows["feature"], orientation="h", marker_color=ACCENT,
            text=[f"{v:.1f}%" for v in rows["gain_pct"]], textposition="outside",
            cliponaxis=False, hovertemplate="%{y}: %{x:.1f}% of gain<extra></extra>"))
        style(fig, 400)
        fig.update_layout(bargap=0.3, barcornerradius=4)
        fig.update_xaxes(range=[0, 1.2 * rows["gain_pct"].max()], ticksuffix="%")
        fig.update_yaxes(autorange="reversed", showgrid=False)
        with column:
            st.markdown(f"**{MODELS[model]}: top 10**")
            show_chart(fig)
    st.caption("Gain is how much each predictor improved the fit in training. It does not show "
               "cause, and it tends to favor predictors with many values, such as destination.")
    view_data(data)


def km_section():
    st.subheader("How long flights wait to leave (2023-24)")
    data = load_insight("train_km_time_block")
    at_30 = data[data["minute"] == 30].set_index("time_block")["not_departed_pct"]
    high, low = at_30.idxmax(), at_30.idxmin()
    st.markdown(f"**Takeaway:** 30 minutes after schedule, {at_30[high]:.1f}% of "
                f"{high.lower()} flights had not left, compared with {at_30[low]:.1f}% of "
                f"{low.lower()} flights.")
    fig = go.Figure()
    for block, (label, color, dash) in BLOCKS.items():
        d = data[data["time_block"] == block]
        fig.add_scatter(x=d["minute"], y=d["not_departed_pct"], mode="lines", name=label,
                        line={"color": color, "width": 2, "dash": dash, "shape": "hv"},
                        hovertemplate="%{y:.1f}%")
    style(fig, 420)
    fig.update_layout(hovermode="x unified",
                      legend={"orientation": "h", "x": 0, "y": 1.02, "yanchor": "bottom"})
    fig.update_xaxes(title_text="Minutes after scheduled departure", range=[0, 180], dtick=30)
    fig.update_yaxes(title_text="Not yet departed", ticksuffix="%", rangemode="tozero")
    show_chart(fig)
    st.caption("Kaplan-Meier curves by scheduled time block. Cancelled flights never leave, so "
               "the curves level off above zero.")
    view_data(data)


def insights_page():
    st.header("Insights")
    st.warning(EXPLORATORY, icon=":material/science:")
    names = ["rates_by_split", "train_rates_by_group", "train_routes", "feature_importance",
             "train_km_time_block"]
    if not all((OUT / "insights" / f"{name}.csv").exists() for name in names):
        st.info("The insight files are missing. Run `python programs/14_insights.py` from the "
                "project root, then reload this page.")
        return
    for section in [split_section, group_section, route_section, importance_section,
                    km_section]:
        section()


@st.cache_resource
def early_model():
    return what_if.load_model()


@st.cache_data(show_spinner="Reading the latest rates and schedules...")
def recent_data():
    return what_if.load_recent()


def what_if_page():
    st.header("What-if forecast")
    st.warning(f"{EXPLORATORY}. These forecasts have not been tested.",
               icon=":material/science:")
    recent = recent_data()
    last, schedules = recent["last"], recent["schedules"]

    first, second, third = st.columns(3)
    origin = first.selectbox("From", list(AIRPORTS),
                             format_func=lambda a: f"{a} - {AIRPORTS[a]}")
    at_origin = schedules[schedules["ORIGIN"] == origin]
    carrier = second.selectbox("Airline", sorted(at_origin["OP_UNIQUE_CARRIER"].unique(),
                                                 key=airline), format_func=airline)
    dest = third.selectbox(
        "To", sorted(at_origin.loc[at_origin["OP_UNIQUE_CARRIER"] == carrier, "DEST"]))
    first, second, _ = st.columns(3)
    # Only dates after the data ends, so every rate comes from before the flight.
    earliest, latest = last + timedelta(days=9), last + timedelta(days=365)
    default = min(max(Date.today() + timedelta(days=7), earliest), latest)
    day = first.date_input("Date", value=default, min_value=earliest, max_value=latest)
    dep_time = second.time_input("Departure time (local)", value=time(17, 0), step=300)

    row, arrives, route_flights = what_if.build_inputs(recent, carrier, origin, dest, day,
                                                       dep_time)
    probs = what_if.forecast(early_model(), row)

    st.subheader(f"{airline(carrier)}, {origin} → {dest}, {day:%b} {day.day} "
                 f"at {dep_time:%H:%M}")
    for column, (outcome, label) in zip(st.columns(3), OUTCOMES.items()):
        column.metric(label, f"{100 * probs[outcome]:.1f}%", border=True)
    show_chart(probability_chart({f"early_{o}": p for o, p in probs.items()},
                                 {"early": "Early model"}))
    if route_flights < 100:
        st.info(f"Only {route_flights} recent flights on this route, so its rates are rough.")

    st.subheader("What is estimated")
    st.markdown(
        f"- **Route and airline delay and cancellation rates:** from the last "
        f"{what_if.RATE_DAYS} days of data ({recent['rates_from']} to {last}), not the days "
        "just before your flight. The further ahead your date, the more out of date they are.\n"
        f"- **Airport traffic that hour:** {row['ORIGIN_SCHED_DEPS_HOUR']:.1f} departures and "
        f"{row['ORIGIN_SCHED_ARRS_HOUR']:.1f} arrivals, the average for the same weekday and "
        f"hour over the last {what_if.VOLUME_WEEKS} weeks of data. It reflects the season the "
        "data ends in.\n"
        f"- **Arrival time:** {arrives:%H:%M} local, from this airline's typical scheduled "
        "flight time on the route.")
    st.caption("Airline, route, distance, date, time and federal holidays are used as they are. "
               "The list has only routes each airline flew in the recent data. No weather or "
               "live information is used.")


st.set_page_config(page_title="Flight Delay Predictor", page_icon="✈️", layout="wide")
page = st.navigation([
    st.Page(flights_page, title="Flights", icon="✈️", default=True),
    st.Page(results_page, title="Test results", icon="📊"),
    st.Page(insights_page, title="Insights (exploratory)", icon="🔎"),
    st.Page(what_if_page, title="What-if (exploratory)", icon="🧪"),
])
st.title("Flight Delay Predictor")
st.caption("Forecasts of late departures and cancellations from EWR, JFK, LGA and PHL, made "
           "7 days and 3 hours ahead and tested on 2026 flights the models never trained on.")
page.run()
with st.sidebar:
    st.divider()
    st.subheader("About")
    st.write("A portfolio project using public BTS on-time data, dbt, LightGBM, and an "
             "independent check in R. Forecasts on the Flights page were saved from one final "
             "test run. What-if forecasts are exploratory.")
    st.markdown(f"[View the code on GitHub]({REPO})")
