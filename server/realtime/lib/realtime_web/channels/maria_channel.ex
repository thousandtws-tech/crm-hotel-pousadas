defmodule RealtimeWeb.MariaChannel do
  @moduledoc """
  Eventos ao vivo da Maria por conversa — o serviço Python publica via
  `ext:` do /api/ingest (status "digitando"/"pronto", resposta, escalada);
  a equipe assina `ext:maria:<conversa>` no inbox.
  """

  use Phoenix.Channel

  @impl true
  def join("ext:maria:" <> conversa, _params, socket) do
    if Regex.match?(~r/^[a-zA-Z0-9_-]{1,64}$/, conversa) do
      {:ok, socket}
    else
      {:error, %{reason: "conversa inválida"}}
    end
  end
end
